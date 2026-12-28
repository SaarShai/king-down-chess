import { pieceSign, controlSign } from './sword-signs';
import { alignPortrait } from './giant';
import { clearLayer, inkBox, placeLayer, watchCourt, type SwordGrid } from './sword-grid';
import { turnMarks } from '../../interface/play/turn-marks';
import { CARD_PICTURES } from './card-pictures';
import type { MatchFit } from './fit';
import { onlineEnd } from '../../interface/play/after/online-end';
import './sword.css';
import { lastFilm } from './giant-life';
import { lightSide, mixPoses, turnOf } from './king-turn';
import { inNight, turnLight } from './turn-light';
import { drawSheath, Sheath } from './sheath';
import { onDrama } from '../../interface/play/drama';
import { still } from '../../interface/motion/play';
import { CardFront, fanDrop, paintOrder, CROP, handPicture, type FrontCard } from './card-front';
import './cards.css';
import { imprint, sizeFor, widthOf, type Metal } from './imprint';
import { covers, fit, isReady, ready, widthOf as lettersOf } from '../../interface/play/page/letters';
import { pair, shorten } from './moves';
import { drawEnd, readyEnd, waysOf, type End } from '../../interface/play/after/end';
import { readyEndPhone } from '../../interface/play/after/end-phone';
import { beside, hangLineup, lineupOf, SHORT } from './lineup';
import { answersOf, hangAnswers, isLong, SHEETS, stripIn, type Answers, type Sheet } from './answers';
import * as small from './sword-phone';
import { cardFlight, cardSounds, readyFlight } from './card-flight';
import { setCardWay } from './card-way';
import { Clocks } from './clocks';
import { wing } from './power-signs';
import { askOf, drawAsk, type Ask } from './ask';
import { DAILY_PICTURES, dailyPlaces, drawDaily, LESSON_PICTURES, lightDaily, pageOf, type DailyView } from './daily';
import { drawTask, TASK_PLACES, taskOf, taskPictures } from './task-phone';
import { isPiece, isStep, named, nameOnBoard, partsOf, writeNamed } from './named';
import { cardSign, even, goldEdge, HIS, HIS_PHONE, HIS_WINDOW, HisHand, LEFT, shortScroll, type HisCard } from './his-hand';


const WIDE = 718, TALL = 937, FOLDER = '/ui/lands/sword/';
type At = readonly [x: number, y: number];
export type Box = readonly [x: number, y: number, w: number, h: number];
/** The corners of the pictures. */
export const PARTS = { chains: [208, 713], scroll: [203, 742], sword: [204, 832], 'sword-down': [204, 835], 'sword-covered': [204, 832], 'sword-cold': [204, 832], anvil: [13, 863], 'chains-hand': [209, 717], rail: [208, 54], 'look-back': [240, 778], 'look-back-off': [240, 778], chain: [208, 713], undo: [361, 869], close: [364, 870], back: [364, 869], next: [365, 870],
  menu: [653, 0], 'menu-down': [653, 0], film: [630, 776], decree: [24, 9], 'end-chains': [121, 716], 'end-home': [290, 778], 'end-rewind': [291, 780], 'end-share': [291, 777] } satisfies Record<string, At>;
/** The places of the buttons and of the paper. A finger needs 44 pixels. */
export const PLACES = {
  back: [233, 762, 128, 46], moves: [365, 756, 315, 57], words: [237, 758, 424, 54], aside: [376, 758, 285, 54], list: [204, 718, 488, 110],
  undo: [351, 851, 120, 56], end: [484, 848, 212, 64], earlier: [347, 851, 108, 56], later: [457, 851, 96, 56], now: [555, 851, 100, 56], power: [15, 885, 166, 44], foe: [172, 56, 190, 44], name: [32, 868, 132, 26], menu: [650, 10, 60, 60],
  'to-home': [142, 760, 118, 50], 'to-past': [268, 760, 164, 50], 'to-share': [440, 760, 120, 50], 'to-next': [218, 846, 384, 64],
} as const satisfies Record<string, Box>;
/** With cards: the scroll hangs so much higher, its list opens downwards, and your hand lies between the board and the sword. */
const RISE = 673;
export { RISE as RAISED };
const up = ([x, y, w, h]: Box): Box => [x, y - RISE, w, h];
export const HAND_PLACES: Record<keyof typeof PLACES | 'hand' | 'cards', Box> = { ...PLACES, back: up(PLACES.back), moves: up(PLACES.moves), words: up(PLACES.words), aside: up(PLACES.aside), foe: [172, 40, 190, 44], hand: [199, 727, 501, 105], cards: [533, 12, 98, 52] };
/** The clocks (clocks.ts) take the upper row of a taller scroll: everything else on it stands so much lower. */
const ROW = 18;
/** The paper with a clock and a rule of three lines. It grows down to the guard of the sword. */
export const THREE = 139;
/** One card of the hand in dots, and its lean: they lie like a fan. */
const CARD = { wide: 126, tall: 112, step: 125, lean: .023 } as const;
/** The new pictures (cards.css has the same list). Every other card shows the picture of today. */
export const PAINTED = CARD_PICTURES;
const NAMES: Record<string, string> = { spirit: 'Spirit King', flame: 'Flame King', frost: 'Frost King', stratus: 'Sky King', mud: 'Earth King', shadow: 'Shadow King' };

const pictures = new Map<string, HTMLImageElement>();
/** Loads a picture once. The canvas is drawn again when it is there. */
export function picture(name: string, then: () => void): HTMLImageElement | undefined {
  let image = pictures.get(name);
  if (!image) { image = new Image(); pictures.set(name, image); image.src = name.startsWith('/') ? name : `${FOLDER}${name}.webp`; }
  if (image.complete) return image.naturalWidth ? image : undefined;
  image.addEventListener('load', then, { once: true }); return undefined;
}
/** A King in his pose. He asks for all his poses at once, and until the new one is there he keeps one that is: he never leaves his place for a moment. */
function posed(king: string, pose: string, then: () => void): [name: string, image: HTMLImageElement] | undefined {
  const all = [pose, 'rest', 'awake', 'check'].map(one => { const name = `${king}-${one}`; return [name, picture(name, one === pose ? then : () => {})] as const; });
  return all.find((one): one is [string, HTMLImageElement] => !!one[1]);
}
/** The pictures of every match, asked for early, so that they wait for the table and not the table for them. */
export function readySword(): void { for (const [, side] of ENDS) picture(side, () => {}); for (const name of Object.keys(PARTS)) picture(name, () => {}); }

function taskArt(phone: boolean, daily: boolean): readonly string[] {
  return phone ? taskPictures(daily) : daily ? DAILY_PICTURES : LESSON_PICTURES;
}

export interface Seats {
  king: string; army: string; clock: boolean;
  hand: readonly { id: string }[]; theirs: readonly { id: string }[];
}
/** Load the pictures needed to play this position before hiding the plain
 * controls. Films, the winner's board and other later effects are optional. */
export async function loadSword(game: HTMLElement | Seats, phone: boolean): Promise<void> {
  const files = ['menu', 'menu-down', 'chain'];
  if ('dataset' in game && game.dataset.puzzle) {
    files.push(...taskArt(phone, game.dataset.puzzle === 'daily'));
    const lesson = pageOf(game, [])?.lesson;
    if (lesson) files.push(`/ui/lands/learn/${phone ? 'phone' : 'window'}/book-${lesson}.webp`);
  } else {
    const { king, army, hand, theirs, clock } = 'dataset' in game ? look(game, '', phone) : game;
    files.push('scroll', 'anvil', 'sword', 'sword-down', 'sword-cold', 'sword-covered', 'undo', 'look-back', 'look-back-off');
    if (!phone) files.push('chains');
    if (NAMES[king]) for (const pose of ['rest', 'awake', 'check']) files.push(`kings/${king}-${army}-${pose}`);
    if (clock) files.push(hand.length ? 'watch-small' : 'watch-large', 'flag');
    for (const { id } of hand) if (id) files.push(artOf(id));
    for (const { id } of theirs) if (id && (HIS as readonly string[]).includes(id)) files.push(`/ui/lands/hand/his/${id}.webp`);
  }
  await Promise.all([ready(), ...files.map(async file => {
    picture(file, () => {});
    const image = pictures.get(file)!;
    try { await image.decode(); }
    catch (error) { if (pictures.get(file) === image) pictures.delete(file); throw error; }
  })]);
}

const ENDS = [['lose', 'ends/lose-spirit']] as const;
const words = (part: Element | null | undefined) => part?.textContent?.trim() ?? '';
interface Move { army: 'w' | 'b'; card?: string; piece?: string; text: string; taken?: string; after?: string }
/** One row of the list of all moves, for the narrow scroll: the symbol of the piece, and for a captured one its symbol too. */
export function moveOf(text: string, piece: string | undefined, army: 'w' | 'b'): Move {
  const said = shorten(text, !!piece), hit = /^(captures|shoots) ([A-Z][a-z]+)(.*)$/.exec(said);
  if (hit && piece) return { army, piece, text: hit[1], taken: hit[2].toLowerCase(), after: hit[3].replace(/^, /, '') };
  const mate = /^(.+), (check(?:mate)?)$/.exec(said); return mate ? { army, piece, text: mate[1], after: mate[2] } : { army, piece, text: said };
}
interface Slot { text: string; at: Box; sign?: keyof typeof PARTS; main?: boolean; /** One of two answers of the same weight. */ pair?: boolean; id: string }
interface Card extends FrontCard { id: string }
interface Speech { title: string; body: string; instruction?: boolean; figure?: string; film: boolean; red: boolean; /** Beside a clock: one row, also in smaller letters. */ line?: boolean }
interface View { daily?: DailyView; /** "Capture or push?" */ ask?: Ask; /** Another question: the scroll holds its answers (answers.ts). */ more?: Answers; strip: string; /** A clock stands over the last moves (clocks.ts). */ clock: boolean; end?: End; speech?: Speech; tag: string; menu: boolean; gone: boolean; hand: readonly Card[]; theirs: readonly HisCard[]; /** What his open card does, for a phone: there it stands below the card, and the scroll keeps the moves. */ rule?: string; foeKing: string; foePose: string; king: string; army: string; pose: string; name: string; metal: Metal; power: string; live: boolean; uses: number; left: number; rests: boolean; list: boolean; words: boolean; back: '' | 'on' | 'off'; open: boolean; moves: readonly Move[]; slots: readonly Slot[]; foe: string; his: string; hisLive: boolean; pressed: string }

const cardOf = (src: string | null | undefined) => /card-([a-z]+)\./.exec(src ?? '')?.[1] ?? '';
const PIECES = 'pawn|knight|bishop|rook|queen|king|archer|paladin|guard|maester|beast|ogre';
export function waitingMove(title: string, army: 'w' | 'b', history: boolean): Move | undefined {
  const text = title.replace(/\.$/, '');
  // Check is a second row of the new move. It must not bring back the previous pair.
  if (!text || history && !isStep(text.replace(/, check(?:mate)?$/, ''))) return;
  const piece = new RegExp(`^(${PIECES})\\b`, 'i').exec(text)?.[1].toLowerCase();
  if (piece || !history) return moveOf(text, piece, army);
}
const pieceIn = (row: HTMLElement) => new RegExp(`/(?:[\\w-]+-)?(${PIECES})-`).exec(row.querySelector('img')?.getAttribute('src') ?? '')?.[1];
/** What the match has to say, for the letters of the scroll. Nothing, when it says it with buttons or with a clock of its own. */
function speechOf(game: HTMLElement, known: readonly string[], timed: boolean): Speech | undefined {
  const reader = game.querySelector('.play-reader'), copy = reader?.querySelector('.play-narr-copy'); if (!copy || reader!.querySelector('.online-status, .online-actions .kd-button')) return undefined;
  const parts = [...copy.children].map(part => [part.matches('.play-headline'), words(part).replace(/\s+/g, ' ') + (part.matches('.turn-clock:not([hidden])') && words(part) ? '.' : '')] as const).filter(([, text]) => text), title = parts.filter(([head]) => head).map(([, text]) => text).join(' '), body = parts.filter(([head]) => !head).map(([, text]) => text).join(' ');
  const foot = game.querySelector('.play-foot:not([hidden])'), todo = game.dataset.armed ? words(foot) : ''; if (!title && !body) return undefined;
  const [, piece, army] = new RegExp(`/(?:[\\w-]+-)?(${PIECES})(?:-\\w+)?-([wb])\\b`).exec(copy.parentElement?.querySelector('.play-art')?.getAttribute('src') ?? '') ?? [], red = game.hasAttribute('data-loss') || /\bcheck\b/i.test(title);
  const film = !!reader!.querySelector('.play-clip'), theirs = nameOnBoard(title), one = !!piece && (theirs ?? title).toLowerCase() === piece;
  // The card in use stands up in the hand: what to choose now is the heading of its rule.
  if (todo && body && !body.includes(todo)) return { title: todo, instruction: true, body, film, red };
  // A piece shows as its symbol, and its rule begins with its name. The name of a power or a card stands already where you pressed it.
  return body && (one || known.includes(title) || timed && isStep(title)) ? { title: '', body: one && isPiece(theirs ?? title) ? named(theirs ?? title, body) : body, film, red, ...timed && isStep(title) && { line: true }, ...one && { figure: `${piece}-${army}` } } : { title, body, film, red };
}
/** The end of the match as the banner, the scroll and the sword say it. */
export function endOf(game: HTMLElement, foe: string, king: string): End | undefined {
  const card = game.dataset.reading === 'result' ? game.querySelector<HTMLElement>('.play-result:has(.play-result-solo)') : null, one = (what: string) => card?.querySelector<HTMLElement>(what), next = one('.result-next .kd-button[data-kind=main]'); if (!card || !next) return undefined;
  const label = (button: HTMLElement | null | undefined) => words(button?.querySelector('[data-button-label]')) || button?.ariaLabel || '', cause = words(one('.play-result-cause')), lost = card.dataset.outcome === 'loss';
  const crown = card.dataset.crown, prize = words(one('.play-result-crown')), easier = words(one('.play-result-ease'));
  // After a loss "Show my mistake" opens the same page at the turn that cost the match: it takes the place of Look back.
  const past = one('.play-result-turn') ?? one('.play-result-review'), full = one('.play-result-full');
  const ways = [['to-home', one('.play-result-home'), 'end-home'], ['to-past', past, 'end-rewind'], ['to-share', full ?? one('.crown-print'), full ? undefined : 'end-share']] as const;
  return { title: words(one('h3')), lines: [prize || (lost && foe ? `The ${foe} wins.` : ''), cause, easier].filter(Boolean),
    hangs: crown && NAMES[crown] ? `ends/${card.hasAttribute('data-ghost-crown') ? 'ghost' : 'prize'}-${crown}` : lost && king === 'spirit' ? ENDS[0][1] : '',
    time: card.dataset.time, links: ways.flatMap(([id, button, sign]) => button && !button.hidden ? [{ id, text: label(button), sign, long: button === past && card.dataset.longReview !== undefined }] : []), next: label(next) };
}
/** What the match says now, read from its own marks and buttons. */
function look(game: HTMLElement, pressed: string, phone = false, lowSky = false, scale = phone ? 2 / 3 : 1, offset = 0): View {
  const P = PLACES;
  const one = <T extends HTMLElement = HTMLElement>(what: string) => game.querySelector<T>(what), { tray, says, back } = game.dataset, list = game.hasAttribute('data-scroll-open');
  const [, king = '', army = 'w'] = /king-(\w+)-([bw])\b/.exec(one<HTMLImageElement>('.play-own > .own-bust')?.getAttribute('src') ?? '') ?? [];
  const power = one('.play-own > .play-power'), his = one('.play-opp .play-power'), notches = [...power?.querySelectorAll<HTMLElement>('.play-power-notch') ?? []], can = (part: HTMLElement | null) => !!part && part.dataset.spent !== 'true' && part.dataset.notNow !== 'true';
  const rows = [...game.querySelectorAll<HTMLElement>('.match-scroll .scroll-log > .scroll-move')], now = rows.findIndex(row => row.getAttribute('aria-current') === 'step'), other = army === 'w' ? 'b' : 'w';
  const moves: Move[] = pair(rows, now).map(row => moveOf(words(row.querySelector('.scroll-words')), pieceIn(row), row.dataset.side === 'mine' ? army as 'w' | 'b' : other));
  const online = game.dataset.reading === 'result' && one('.play-result[data-online-end]');
  const side = lightSide(game.dataset), over = game.matches('[data-moment], [data-state=result]'), slots: Slot[] = [], put = (id: string, button: HTMLElement | null | undefined, at: Box, more: Partial<Slot> = {}) => {
    if (!button || button.hidden || button.matches('[aria-disabled=true], :disabled')) return;
    slots.push({ id, text: words(button.querySelector('[data-button-label], .play-turn-action-label')) || button.ariaLabel || '', at, ...more });
  };
  const ask = over ? undefined : askOf(game), more = over || ask ? undefined : answersOf(game);
  if (over) slots.length = 0; else if (ask) slots.push({ id: 'undo', text: ask.answers[0], at: P.undo, pair: true }, { id: 'end', text: ask.answers[1], at: P.end, pair: true }); else if (back === 'past') { put('earlier', one('.scroll-foot > .foot-first'), P.earlier, { sign: 'back' }); put('later', one('.scroll-foot > .foot-later'), P.later, { sign: 'next' }); put('now', one('.scroll-foot > .foot-now'), P.now, { main: true }); }
  else if (back === 'list') put('undo', one('.scroll-foot > .foot-first'), P.undo, { sign: 'close' });
  else {
    const notice = [...game.querySelectorAll<HTMLElement>('.online-actions .kd-button')];
    const cancel = one('.play-turn-slip:not([hidden]) > .play-cancel-armed'), away = tray === 'wait' && game.matches('[data-watching], [data-away]');
    if (notice.length) { put('end', notice[0], P.end, { main: true }); put('undo', notice[1], P.undo); }
    // The other person can need days for a move, and Menu has no Home then: the sword has it, and your next match beside it.
    else if (away) { put('undo', one('.play-turn .play-wait-home'), P.undo); put('end', one('.play-turn .play-next-game'), P.end, { main: true, text: 'Next match' }); }
    else {
      put('undo', cancel ?? one(':scope > .ask-strip > .ask-cancel') ?? (tray === 'hand' || tray === 'wait' ? null : one('.play-turn .play-step-back')), P.undo, { sign: cancel || more ? 'close' : 'undo' });
      // Online, "Next match" stands hidden before "Send turn".
      if (tray !== 'hand' && tray !== 'wait') put('end', one('.play-turn .play-turn-buttons > .kd-button[data-kind=main]:not(.play-next-game)'), P.end, { main: true });
    }
  }
  // Only an open card turn replaces history. The original words still win
  // for a warning, selection, question or result.
  const copy = one('.play-reader .play-narr-copy'), step = copy?.querySelector('.play-step');
  const pending = step && !list && !over && !more && !ask && tray === 'seal' ? turnMarks.get(step) : undefined;
  const calm = tray === 'seal' && !game.dataset.armed && !game.hasAttribute('data-loss') && (game.dataset.notice ?? '0') === '0' && !!copy
    && [...copy.children].every(part => part.matches('.play-headline') || !words(part) || pending && part === step);
  if (calm && pending) moves.splice(0, moves.length, ...pending.map(mark => ({
    ...mark, army: army as 'w' | 'b', card: mark.card && artOf(mark.card),
  })));
  const place = (card: HTMLElement) => ({
    seat: Number(card.dataset.seat ?? 0),
    spent: card.dataset.spent === 'true' || card.hasAttribute('data-returning'),
    up: card.getAttribute('aria-pressed') === 'true',
  });
  const cards = [...game.querySelectorAll<HTMLElement>('.play-own > .play-hand > .play-card')].map(card => ({ id: cardOf(card.querySelector('img')?.getAttribute('src')), name: words(card.querySelector('[data-button-label]')), ...place(card), away: card.dataset.carried !== undefined }));
  const [, foeKing = '', foeArmy = 'b'] = /king-(\w+)-([bw])\b/.exec((one<HTMLImageElement>('.play-opp .rival-seat img[src*="king-"]') ?? one<HTMLImageElement>('.play-opp img[src*="king-"]'))?.getAttribute('src') ?? '') ?? []; // the last move, before the seat, can hold the picture of your King
  const clock = one(':scope > .play-clock'), above = game.dataset.sword === 'hand' && !one('.play-his-card'); // in an exercise with cards the time still stands on the anvil
  const marks = [...game.querySelectorAll<HTMLElement>('.play-opp .play-rival-mark')], theirs = [...game.querySelectorAll<HTMLElement>('.play-opp .play-his-card')].map((card, i) => ({ id: cardOf(marks[i]?.style.backgroundImage), name: words(card.querySelector('[data-button-label]')) || words(card), ...place(card) })), hisCard = theirs.find(card => card.up);
  const strip = over ? '' : lineupOf(game), asked = !over && !strip && !more && (!!ask || says === 'theirs' || says === 'words' && !list && !calm), speaks = asked && !(phone && hisCard && !lowSky);
  // Right before End turn, show the same move as the arrow. Leave the
  // history itself alone. Undo and Look back read the original rows.
  if (calm && !speaks && !list && !over && !more && !ask && back !== 'past') {
    const title = words(copy?.querySelector('.play-headline'));
    const waiting = waitingMove(title, army as 'w' | 'b', moves.length > 0);
    if (waiting) moves.splice(0, moves.length, waiting);
  }
  const foe = words(one('.play-opp .play-opponent-name')), end = online ? onlineEnd(online, phone, scale, offset) : endOf(game, foe, king), clip = words(his?.querySelector('[data-button-label]')), mark = rows.length && back === 'past' ? `Move ${(now < 0 ? rows.length : now + 1)} of ${rows.length}` : '';
  return {
    daily: game.dataset.sword === 'hand' ? undefined : (phone ? taskOf : pageOf)(game, slots.map(({ id, text, pair }) => ({ id, text, pair }))), ask, strip, clock: !!clock && !above && !over && !list, end, speech: speaks && !ask ? speechOf(game, [clip, words(power?.querySelector('[data-button-label]')), ...cards.map(card => card.name)].filter(name => name !== hisCard?.name), !!clock && !above && !over && !list) : undefined, rule: hisCard && phone && !ask && (asked || strip) ? speechOf(game, [], false)?.body : undefined, tag: mark, menu: !!one('.play-menu-button:not([hidden])'),
    gone: over && game.dataset.reading === 'result' && !end, hand: cards, theirs,
    foeKing: game.dataset.giant || !NAMES[foeKing] ? '' : `${foeKing}-${foeArmy}`, foePose: one('.play-opp [data-check=true]') ? 'check' : side === 'rival' ? 'awake' : 'rest', king, army, pose: side !== 'own' ? 'rest' : one('.play-own .play-seat-ring[data-check=true]') ? 'check' : 'awake', // With a clock and a hand of cards the anvil shows the time, in the letters of the name: hot when little is left, cold while it rests.
    name: above && words(clock?.querySelector('.play-clock-time')) || (NAMES[king] ?? ''), metal: !above || !clock ? 'silver' : clock.dataset.low === 'true' ? 'hot' : clock.dataset.running === 'false' && tray === 'wait' ? 'cold' : 'silver',
    power: words(power?.querySelector('[data-button-label]')), live: can(power), uses: notches.length, left: notches.filter(notch => notch.dataset.used !== 'true').length, rests: side !== 'own',
    list: list && !over, words: speaks, back: speaks || strip || more || back === 'past' ? '' : back === 'rest' && !over ? 'on' : moves.length ? 'off' : '', open: !!one('.match-scroll .scroll-toggle:not(:disabled)'),
    more, moves: speaks || more || game.hasAttribute('data-keep') ? [] : moves, slots, foe, his: clip, hisLive: can(his), pressed,
  };
}

/** The sign of the list that opens. */
const caret = (g: CanvasRenderingContext2D, x: number, y: number) => { g.fillStyle = '#52252c'; for (let k = 0; k < 7; k++) for (const side of [-1, 1]) inkBox(g, x - 1 + side * k, y - 4 + k, 3, 3); };
const diamond = (g: CanvasRenderingContext2D, x: number, y: number, r: number, ink: string, shine?: string) => { g.fillStyle = ink; for (let k = 1 - r; k < r; k++) inkBox(g, x + Math.abs(k) - r + 1, y + k, 2 * (r - Math.abs(k)) - 1, 1); if (shine) { g.fillStyle = shine; inkBox(g, x, y - 2, 1, 1); } };
/** The bolt of Strike beside his name, as in the still. Every other power has a small gold stone there. */
const BOLT = [[5, 1], [10, -12], [17, -12], [11, -3], [18, -3], [6, 10], [10, 1]] as const;
function bolt(g: CanvasRenderingContext2D, x: number, y: number, dull: boolean): void {
  const fill = (dx: number, dy: number, ink: string) => { g.fillStyle = ink; for (let v = -13; v < 12; v++) for (let u = 0; u < 22; u++) { let inside = false; BOLT.forEach(([ax, ay], i) => { const [bx, by] = BOLT[(i + BOLT.length - 1) % BOLT.length]; if ((ay > v + .5) !== (by > v + .5) && u + .5 < (bx - ax) * (v + .5 - ay) / (by - ay) + ax) inside = !inside; }); if (inside) inkBox(g, x + u + dx, y + v + dy, 1, 1); } };
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 2], [-1, 2], [0, 3]]) fill(dx, dy, '#2e1624'); fill(0, 0, dull ? '#aca6ad' : '#ffc354');
}

/** The paper of the scroll: `tall` grows it in its middle, `wide` cuts its middle out. */
export function paperOn(g: CanvasRenderingContext2D, paper: HTMLImageElement, x: number, top: number, tall = 0, wide = paper.width): void {
  const half = 40, { width: w, height: h } = paper, grown = Math.max(0, tall - h);
  for (const [from, to, n] of wide === w ? [[0, 0, w]] : [[0, 0, wide >> 1], [w - (wide >> 1), wide >> 1, wide >> 1]]) {
    g.drawImage(paper, from, 0, n, half, x + to, top, n, half);
    for (let done = 0; done < grown; done += 8) { const row = Math.min(8, grown - done); g.drawImage(paper, from, done % 16 ? half - 4 : half, n, row, x + to, top + half + done, n, row); }
    g.drawImage(paper, from, half, n, h - half, x + to, top + grown + half, n, h - half);
  }
}

class Sword {
  private readonly canvas = document.createElement('canvas');
  /** On a phone the King opposite lies below the board: the pieces of his first row stand before him. */
  private readonly seat = document.createElement('canvas');
  private readonly corner = document.createElement('canvas');
  private readonly watch: MutationObserver;
  private grid!: SwordGrid;
  private release?: () => void;
  private answerStrip?: HTMLElement | null;
  private readonly clocks: Clocks; private readonly his: HisHand; private low = 0;
  private key = ''; private pressed = ''; private row = ''; private drop = 0; private falling = 0; private menus = false; private lit = false; private readonly front = new CardFront(this.canvas, HAND_PLACES.hand[0] + HAND_PLACES.hand[2] / 2, CARD.step, () => this.again());
  private readonly page = new MutationObserver(() => { const now = !!document.querySelector('dialog[open]'); if (this.menus && !now) requestAnimationFrame(this.wake); this.menus = now; });
  constructor(private readonly game: HTMLElement, private readonly origin: { x: number; y: number }, private readonly hand: boolean, private readonly dot = 1, /** His cards lie open. */ private readonly open = false, private readonly daily = false, private readonly layout?: MatchFit) {
    this.canvas.className = 'kd-sword'; this.canvas.ariaHidden = 'true';
    this.seat.className = 'kd-opposite'; this.seat.ariaHidden = 'true';
    this.corner.className = 'kd-menu-face'; this.corner.ariaHidden = 'true';
    this.clocks = new Clocks(game, picture); this.his = new HisHand(this.phone && !this.lowSky, () => this.again()); this.watch = new MutationObserver(this.draw);
    this.watch.observe(game, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-keep', 'data-look-past', 'data-live-reply', 'data-tray', 'data-armed', 'data-says', 'data-back', 'data-scroll-open', 'data-looking', 'data-state', 'data-moment', 'data-notice', 'data-loss', 'aria-current', 'aria-expanded', 'aria-disabled', 'disabled', 'hidden', 'data-spent', 'data-seat', 'data-returning', 'data-used', 'data-check', 'src', 'aria-pressed', 'data-carried', 'data-giant', 'data-low', 'data-running', 'data-reading', 'data-outcome', 'data-lineup', 'data-finale', 'data-answer'] });
    this.page.observe(document.body, { childList: true });
    game.addEventListener('pointerdown', this.down); for (const end of ['pointerup', 'pointercancel', 'pointerleave'] as const) game.addEventListener(end, this.up);
  }
  /** The drawing for a phone (sword-phone.ts). */
  private get phone(): boolean { return this.layout ? this.layout.cols === 585 : this.dot !== 1; }
  private get lowSky(): boolean { return !!this.layout && this.phone && this.layout.horizon < 300; }
  stands(origin: { x: number; y: number }, hand: boolean, dot = 1, open = false, daily = false, layout?: MatchFit): boolean { return layout?.cols === this.layout?.cols && layout?.wide === this.layout?.wide && layout?.cardTrim === this.layout?.cardTrim && layout?.horizon === this.layout?.horizon && this.canvas.isConnected && open === this.open && daily === this.daily && hand === this.hand && dot === this.dot && origin.x === this.origin.x && origin.y === this.origin.y; }
  private warm?: number;
  belongsTo(game: HTMLElement): boolean { return this.game === game; }
  private cue?: typeof import('./sheath-sound');
  begin(): void {
    if (!this.daily) void import('./sheath-sound').then(cue => {
      if (sword === this) { this.cue = cue; if (!still()) void cue.warm(); }
    }).catch(() => {});
    if (!isReady()) void ready().then(this.again, () => {});
    this.game.querySelector(':scope > .play-board')?.after(this.canvas);
    if (this.phone) this.game.querySelector(':scope > .play-opp')?.before(this.seat);
    this.release = watchCourt(this.game, (pixel, x, y) => {
      this.grid = { pixel, x, y, dot: this.dot, left: -this.origin.x, top: -this.origin.y };
      placeLayer(this.canvas, this.grid, 0, 0, this.phone ? small.WIDE : WIDE, this.phone ? small.TALL : TALL);
      if (this.phone) placeLayer(this.seat, this.grid, 0, 0, 240, 340);
      alignPortrait(this.game, this.grid);
      if (this.layout?.wide) {
        const width = Math.max(44, PLACES.menu[2] * this.dot), dot = 72 * this.dot / 67;
        const button = this.game.clientWidth - 12 * this.dot - width;
        placeLayer(this.corner, { pixel, x: x - button, y, left: (width - 54 * dot) / 2, top: 0, dot }, 0, 0, 54, 67);
      }
      this.again();
    });
    if (this.hand) {
      cardSounds.warm();
      setCardWay(cardFlight, () => cardSounds.lift());
    }
    this.warm = window.setTimeout(() => {
      if (this.hand) {
        const { hand, theirs } = look(this.game, '', this.phone);
        readyFlight([...hand, ...theirs].map(card => card.id));
      }
      for (const name of PIECES.toLowerCase().split('|')) for (const side of ['w', 'b']) for (const kind of ['symbol', 'small']) picture(`pieces/${kind}-${name}-${side}`, () => {});
    }, 1200);
    void document.fonts?.ready.then(this.again);
  }
  end(): void { this.release?.(); this.cue?.stop(); clearTimeout(this.warm); if (this.hand) { cardSounds.stop(); setCardWay(undefined); } cancelAnimationFrame(this.crossing); clearTimeout(this.falling); this.falling = 1; lightDaily(this.game); this.clocks.take(); this.his.end(); this.watch.disconnect(); this.page.disconnect(); this.front.end(); turnLight(this.canvas, undefined, () => undefined); delete this.game.dataset.lettered; delete this.game.dataset.asked; delete this.game.dataset.ends; this.canvas.remove(); this.seat.remove(); this.corner.remove(); this.game.removeEventListener('pointerdown', this.down); for (const end of ['pointerup', 'pointercancel', 'pointerleave'] as const) this.game.removeEventListener(end, this.up); delete this.game.dataset.quiet; }
  private readonly down = (event: PointerEvent): void => {
    const button = (event.target as Element).closest<HTMLElement>('button'); if (!button || button.matches('[aria-disabled=true], :disabled')) return;
    this.pressed = button.matches('.play-menu-button') ? 'menu' : button.matches('.ask-answer') ? `ask-${[...button.parentElement!.children].indexOf(button)}` : button.matches('.ask-cancel') ? 'undo' : button.matches('.kd-daily-next-puzzle, .daily-answer-again, .first-actions > .table-primary, .kd-learn-cheer .kd-gauntlet-primary') ? 'next' : button.matches('.daily-answer-less') ? 'less' : button.matches('.daily-answer-more') ? 'more' : button.matches('.task-replay') ? 'again' : button.closest('.play-result') ? button.matches('.play-result-home') ? 'to-home' : button.matches('.play-result-review, .play-result-turn') ? 'to-past' : button.matches('.crown-print, .play-result-full') ? 'to-share' : 'to-next' : button.matches('.play-card') ? `card-${[...button.parentElement!.children].indexOf(button)}` : button.matches('.play-rival-cards') ? 'cards' : button.matches('.play-his-card') ? `his-${[...button.parentElement!.children].indexOf(button)}` : button.matches('.play-own > .play-power') ? 'power' : button.matches('.play-opp .play-power') ? 'foe' : button.matches('.foot-later') ? 'later' : button.matches('.foot-now') ? 'now' : button.matches('.foot-first') ? { rest: 'back', past: 'earlier' }[this.game.dataset.back ?? ''] ?? 'undo'
      : button.matches('.scroll-toggle') ? 'moves' : button.matches('.play-step-back, .play-cancel-armed, .online-actions > .kd-button ~ .kd-button') ? 'undo' : button.matches('.play-choice-cancel') ? 'cancel' : button.matches('.kd-target-choice > .kd-row > .kd-button') ? button.nextElementSibling ? 'undo' : 'end' : button.matches('.play-turn .kd-button, .online-actions > .kd-button') ? 'end' : ''; this.draw();
  };
  private readonly up = (): void => { if (this.pressed) { this.pressed = ''; this.draw(); } };
  private readonly again = (): void => { this.key = ''; this.draw(); };
  /** The match asks whether you can look back only when it draws itself. His move that ends behind an open menu leaves the button off: the list, opened and closed at once, asks again. */
  private readonly wake = (): void => {
    const { game } = this, { tray, says, back } = game.dataset; if (sword !== this || !game.isConnected || tray !== 'hand' || says !== 'scroll' || back || game.querySelectorAll('.match-scroll .scroll-log > .scroll-move').length < 2) return;
    const held = document.activeElement as HTMLElement | null; game.querySelector<HTMLElement>('.match-scroll .scroll-toggle')?.click(); game.querySelector<HTMLElement>('.scroll-foot[data-mode=list] > .foot-first')?.click(); held?.focus?.({ preventScroll: true });
  };
  readonly draw = (): void => {
    // A late image or font callback can arrive after fallback removed this sword.
    if (sword !== this || this.canvas.parentElement !== this.game) return;
    // A card in the finger shows the picture that it has in the hand.
    const held = this.game.querySelector<HTMLImageElement>(':scope > .card-carried > img'), art = cardOf(held?.getAttribute('src')); if (held && art && held.getAttribute('src') !== artOf(art)) held.src = artOf(art);
    const view = look(this.game, this.pressed, this.phone, this.lowSky, this.dot, this.origin.x);
    // Retargeting a card can replace every hit area without changing any painted words.
    const key = JSON.stringify(view), strip = view.more && stripIn(this.game);
    if (view.clock) this.clocks.wake();
    if (key === this.key && strip === this.answerStrip) return;
    this.key = key; this.answerStrip = strip; lightDaily(this.game, view.daily);
    if (this.layout?.wide) {
      // On a laptop the button hangs outside the board drawing.
      const button = this.game.querySelector('.play-menu-button');
      const face = picture(view.pressed === 'menu' ? 'menu-down' : 'menu', this.again);
      if (button && face) {
        if (this.corner.parentElement !== button) button.append(this.corner);
        const pen = this.corner.getContext('2d')!;
        clearLayer(pen);
        pen.drawImage(face, 0, 0);
      }
      view.menu = false;
    }
    this.lower(view.clock || view.list && !!this.low); if (view.clock) { const [x, y] = this.open ? this.phone ? [320, 870] : [489, 14] : this.phone ? [292, 1035] : [448, 765]; this.clocks.hang(this.canvas, x, y, this.grid, this.open); } else this.clocks.take();
    // The words of the match lie on the paper, or the last moves do: never both.
    if (view.words) delete this.game.dataset.quiet; else if (this.game.dataset.quiet === undefined) this.game.dataset.quiet = '';
    this.game.toggleAttribute('data-asked', !!view.ask); this.game.toggleAttribute('data-lettered', !!view.speech); if (view.end) { this.game.dataset.ends = this.phone ? 'phone' : ''; this.game.dataset.ways = waysOf(view.end.links); } else { delete this.game.dataset.ends; delete this.game.dataset.ways; }
    const g = this.canvas.getContext('2d')!; clearLayer(g); if (this.phone) clearLayer(this.seat.getContext('2d')!); this.lit = turnLight(this.canvas, this.phone || view.gone || view.end || view.daily ? undefined : view, name => picture(name, this.again)); const hand = this.hand && !this.phone && !view.list && !view.gone && !view.end ? view.hand : undefined; if (!hand) this.front.show(undefined, () => undefined);
    if (view.daily || view.gone || view.end) this.cue?.stop();
    if (view.daily) { delete this.game.dataset.quiet; this.game.toggleAttribute('data-lettered', !view.daily.asks); const pens = { get: this.get, again: this.again, pressed: view.pressed, menu: view.menu }; if (this.phone) { drawTask(g, view.daily, pens, this.lowSky ? Math.round(this.origin.y / this.dot) - 56 : 0); if (view.more) this.answers(g, view, SHEETS.task); return; } drawDaily(g, view.daily, pens); if (view.more) this.answers(g, view, SHEETS.daily); const sign = view.pressed === 'menu' ? 'menu-down' : 'menu', image = view.menu && picture(sign, this.again); if (image) g.drawImage(image, ...PARTS[sign]); return; }
    if (view.gone) return; if (view.end) { this.over(g, view.end, view.pressed); return; } this.drop = 0; clearTimeout(this.falling); this.falling = 0;
    const show = (name: keyof typeof PARTS, dx = 0, dy = 0) => { const image = picture(name, this.again); if (image) controlSign(g, name, image, PARTS[name][0] + dx, PARTS[name][1] + dy); };
    if (this.phone) { this.onPhone(g, view, show); return; }
    if (this.open) { this.rival(g, view); this.theirs(g, view); shortScroll(g, view, this.get); hangLineup(g, [LEFT, view.clock ? 41 : 25], this.game, this.again, beside(view.clock)); if (view.more) this.answers(g, view, { ...SHEETS.low, x: LEFT + SHEETS.low.x, y: view.clock ? 41 : 25 }); if (view.list) this.list(g); else this.fan(g, view); this.blade(g, view, show); this.king(g, view, show); if (view.menu) show(view.pressed === 'menu' ? 'menu-down' : 'menu'); if (hand) this.front.show(hand, n => picture(artOf(hand[n].id), this.again)); return; }
    if (this.hand) { show('chains-hand'); show('rail'); } else show('chains');
    if (this.hand || !view.list) { g.save(); if (this.hand) g.translate(0, -RISE); this.scroll(g, view, show); g.restore(); }
    if (view.list) this.list(g); else if (this.hand) this.fan(g, view); this.blade(g, view, show); this.king(g, view, show); this.rival(g, view); if (hand) this.front.show(hand, n => picture(artOf(hand[n].id), this.again));
    if (view.menu) show(view.pressed === 'menu' ? 'menu-down' : 'menu');
  };
  /** With a clock the words and the last moves stand one row lower, and their buttons with them. */
  private lower(clock: boolean): void {
    const low = !clock ? 0 : this.open ? this.phone ? 0 : 9 : this.phone ? 38 : ROW; if (low === this.low) return; this.low = low;
    for (const part of ['back', 'moves', 'words', 'aside'] as const) {
      if (this.layout?.wide && this.open && (part === 'back' || part === 'moves')) continue;
      this.game.style.setProperty(`--s-${part}-y`, `${((this.open ? this.phone ? small.PHONE_HAND : HIS_WINDOW : this.phone ? small.PHONE : PLACES)[part][1] + low) * this.dot - this.origin.y}px`);
    }
  }
  /** The same groups at their places on a phone. */
  private onPhone(g: CanvasRenderingContext2D, view: View, show: (name: keyof typeof PARTS, dx?: number, dy?: number) => void): void {
    const at = ([x, y]: readonly [number, number], draw: () => void) => { g.save(); g.translate(x, y); draw(); g.restore(); }, { SHIFT, SHORT } = small, link = picture('chain', this.again), [left, foot] = view.list ? [2, 850] : this.hand ? [SHORT.x + 1, SHORT.y + 14] : [46, 1006];
    this.king(g, view, show); this.rival(g, view);
    if (this.open && this.lowSky) {
      // Above a shallow sky the four open cards go beside his name, clear
      // of the heads of the back rank. Their rule goes on the lower paper.
      const { x, y, scale } = small.rivalFan(this.origin.y, this.dot);
      at([x, y], () => {
        g.imageSmoothingEnabled = false; g.scale(scale, scale);
        g.translate(-162, -56); this.theirs(g, view);
      });
    } else if (this.open) this.theirs(g, view);
    for (const x of [left + 4, left + (this.hand && !view.list ? SHORT.wide - 21 : 468)]) small.chain(g, link, x, 816, foot);
    if (view.menu) { small.menu(g, picture(view.pressed === 'menu' ? 'menu-down' : 'menu', this.again)); }
    if (view.list) { g.save(); g.translate(SHIFT.list[0], 0); this.list(g); g.restore(); } else if (this.hand) { this.short(g, view, show); this.fan(g, view); } else at([SHIFT.scroll[0], SHIFT.scroll[1] + (view.clock ? 20 : 0)], () => this.scroll(g, view, show));
    at(SHIFT.sword, () => this.blade(g, view, show));
  }
  /** The short scroll above a hand on a phone: Look back stands over the last two moves. */
  private short(g: CanvasRenderingContext2D, view: View, show: (name: keyof typeof PARTS, dx?: number, dy?: number) => void): void {
    const grown = view.clock ? 24 : 0, { x, wide } = small.SHORT, y = small.SHORT.y - grown, tall = small.SHORT.tall + grown, long = document.createElement('canvas'), from = PARTS.scroll[0], half = wide / 2; long.width = WIDE; long.height = tall; this.paper(long.getContext('2d')!, 0, tall);
    g.drawImage(long, from, 0, half, tall, x, y, half, tall); g.drawImage(long, from + 490 - half, 0, half, tall, x + half, y, half, tall);
    if (hangLineup(g, [x, y + grown], this.game, this.again, SHORT)) return; if (view.more) { this.answers(g, view, view.clock ? { ...SHEETS.short, y: 918, tall: 70 } : SHEETS.short); return; }
    const { back, tag, moves, open, pressed, speech } = view, middle = x + half; if (view.ask) { drawAsk(g, view.ask, small.PHONE_HAND.words, pressed); return; } if (speech) { this.speak(g, speech, show, { x: x + 31, y: view.clock ? 918 : 917, room: wide - 60, tall: view.clock ? 62 : 73 }); return; }
    const dip = pressed === 'back' ? 2 : 0, line = (ink: string, at: number) => { g.fillStyle = ink; inkBox(g, middle - 126, at, 252, 1); };
    if (tag) imprint(g, tag, middle, 896, 17, 'umber', .5);
    else if (back) { const wide = widthOf('Look back', 18), start = Math.round(middle - wide / 2); show(back === 'on' ? 'look-back' : 'look-back-off', start - 26 - PARTS['look-back'][0], 896 - 785 + dip); imprint(g, 'Look back', start, 896 + dip, 18, back === 'on' ? 'ink' : 'umber'); if (open && moves.length) caret(g, start + wide + 18, 896); }
    if (tag || back) { line('#bd8e6e', 912); line('#fff1cb', 913); }
    if (moves.length) moves.forEach((move, i) => this.move(g, move, x + 42 + i * 132, (tag || back ? 932 : 917) + (pressed === 'moves' ? 2 : 0), moves.length > 1 ? 126 : 252));
  }
  private answers(g: CanvasRenderingContext2D, { pressed }: View, sheet: Sheet): void { hangAnswers(g, this.game, sheet, pressed.startsWith('ask-') ? Number(pressed.slice(4)) : -1, this.again); }
  /** The paper: its middle rows again and again when it is longer. */
  private paper(g: CanvasRenderingContext2D, top: number, tall = 0): void {
    const paper = picture('scroll', this.again); if (paper) paperOn(g, paper, PARTS.scroll[0], top, tall);
  }
  private scroll(g: CanvasRenderingContext2D, view: View, show: (name: keyof typeof PARTS, dx?: number, dy?: number) => void, paper = true): void {
    const { back, tag, moves, open, pressed, speech, list, clock } = view; if (!clock) { if (view.more && paper && isReady() && isLong(view.more)) { this.paper(g, 719, 126); this.answers(g, view, SHEETS.long); return; } const more = speech && isReady() ? 2 * sayOn(speech).shift : 0; if (paper) this.paper(g, PARTS.scroll[1] - more, more && 88 + more); }
    else { const three = !!speech && isReady() && sayOn(speech, true).rows.length > 2; this.paper(g, 719, three ? THREE : 126); g.fillStyle = '#c99d69'; inkBox(g, 244, 784, 409, 1); g.fillStyle = '#ffefba'; inkBox(g, 244, 785, 409, 1); g.save(); g.translate(0, ROW + (three ? 8 : speech && isReady() ? 1 : 0)); this.scroll(g, { ...view, clock: false }, show, false); g.restore(); return; }
    if (hangLineup(g, PARTS.scroll, this.game, this.again)) return;
    if (view.more) { this.answers(g, view, SHEETS.match); return; }
    if (view.ask) { drawAsk(g, view.ask, PLACES.words, pressed); return; }
    if (speech) { this.speak(g, speech, show, undefined, !paper); return; }
    const dip = pressed === 'back' ? 2 : 0, line = () => { g.fillStyle = '#bd8e6e'; inkBox(g, 368, 769, 1, 32); g.fillStyle = '#fff1cb'; inkBox(g, 369, 770, 1, 31); };
    if (tag) { imprint(g, tag, 303, 785, sizeFor(tag, 16, 116, 14), 'umber', .5); line(); }
    else if (back) { show(back === 'on' ? 'look-back' : 'look-back-off', 0, dip); imprint(g, 'Look back', 268, 785 + dip, 16, back === 'on' ? 'ink' : 'umber'); line(); }
    if (!moves.length) return; const y = 785 + (pressed === 'moves' ? 2 : 0);
    moves.forEach((move, i) => this.move(g, move, 382 + i * 137, y, moves.length > 1 ? 129 : 262));
    if (open && !list) caret(g, 654, y);
  }
  /** What the match says, in the middle of the paper: a line, or a heading over its rule. A long rule has two lines, on a taller paper. */
  private speak(g: CanvasRenderingContext2D, { title, body, figure, film, red, line }: Speech, show: (name: keyof typeof PARTS, dx?: number, dy?: number) => void, narrow?: { x: number; y: number; room: number; tall: number }, clock = false): void {
    if (narrow) { const { x, y, room, tall } = narrow, main: Metal = red ? 'red' : !title && partsOf(body) ? 'umber' : 'ink', wide = room - (film ? 28 : 0), size = line ? Math.max(14, sizeFor(body, 16, wide, 14)) : broken(body, 16, wide).length + (title ? 1 : 0) > (widthOf(body, 14) <= wide ? 1 : 3) ? 14 : 16, rows: [string, number, Metal][] = [...title ? broken(title, 17, wide).map(row => [row, 17, main] as [string, number, Metal]) : [], ...body ? evenRows(body, size, wide).map(row => [row, size, title ? 'umber' : main] as [string, number, Metal]) : []], step = Math.min(20, Math.floor(tall / rows.length)); rows.forEach(([row, high, metal], i) => rule(g, row, x, Math.round(y - (rows.length - 1) * step / 2 + i * step), sizeFor(row, high, wide, 12), metal)); if (film) show('film', x + room - 21 - PARTS.film[0], y - 785); return; }
    if (!isReady()) return; const head = figure && picture(`pieces/symbol-${figure}`, this.again), { rows, middle, shift } = sayOn({ title, body, figure, film, red, line }, clock), y = 785 - shift;
    if (head) pieceSign(g, head, 243, 770); if (film) show('film');
    for (const { text, at, size, tone } of rows) if (covers(text)) writeNamed(g, text, { face: 'strong', size, tone, x: middle, y: y + at }); else imprint(g, text, middle, y + at, size, tone, .5);
  }
  /** The open list: every move is a button of the match with its picture drawn here, White and Black side by side. */
  private list(g: CanvasRenderingContext2D): void {
    const [, y, , h] = this.phone ? small.PHONE.list : PLACES.list, high = Math.round(44 / this.dot), log = this.game.querySelector<HTMLElement>('.match-scroll .scroll-log'); this.paper(g, y, h + 1); if (!log) return;
    const [, , army = 'w'] = /king-(\w+)-([bw])\b/.exec(this.game.querySelector('.play-own > .own-bust')?.getAttribute('src') ?? '') ?? []; let current: HTMLElement | undefined;
    for (const row of log.querySelectorAll<HTMLElement>('.scroll-move')) {
      const now = row.getAttribute('aria-current') === 'step', side = row.dataset.side === 'mine' ? army as 'w' | 'b' : army === 'w' ? 'b' : 'w', move = moveOf(words(row.querySelector('.scroll-words')), pieceIn(row), side); if (now) current = row;
      const ready = (!move.piece || picture(`pieces/symbol-${move.piece}-${side}`, this.again)) && (!move.taken || picture(`pieces/small-${move.taken}-${side === 'w' ? 'b' : 'w'}`, this.again)), key = `${this.dot}|${this.grid.pixel}|${now}|${!!ready}|${row.textContent}`; if (row.dataset.drawn === key) continue; row.dataset.drawn = key;
      const sheet = document.createElement('canvas'); placeLayer(sheet, this.grid, 0, 0, 212, high);
      row.style.backgroundSize = `${sheet.style.width} ${sheet.style.height}`;
      const pen = sheet.getContext('2d')!;
      if (now) { block(pen, 1, Math.round(high / 2) - 20, 208, 40, 3, '#c99c66'); block(pen, 2, Math.round(high / 2) - 19, 206, 38, 2, '#f0d49c'); }
      this.move(pen, move, 14, Math.round(high / 2), 186); row.style.backgroundImage = `url(${sheet.toDataURL()})`;
    }
    const step = current?.dataset.step ?? ''; if (current && step !== this.row) { this.row = step; const row = current; requestAnimationFrame(() => { const a = row.getBoundingClientRect(), b = log.getBoundingClientRect(); if (a.top < b.top - 1 || a.bottom > b.bottom + 1) log.scrollTop += a.top - b.top; }); }
  }
  /** The match is over: the banner falls before the sky, and the ways on hang where you know them. */
  private over(g: CanvasRenderingContext2D, end: End, pressed: string): void {
    const falls = [-150, -84, -30, 5, 0], still = matchMedia('(prefers-reduced-motion: reduce)').matches; if (still) this.drop = falls.length - 1;
    // Pictures that arrive draw the page again: they must not start a second fall.
    if (this.drop < falls.length - 1 && !this.falling) {
      const fall = () => { this.falling = 0; this.drop++; this.again(); };
      // Let the result event reach the King before the first banner frame.
      const start = () => {
        const film = lastFilm(this.game);
        if (!film) { fall(); return; }
        this.falling = -1;
        void film.then(() => { if (this.falling < 0) fall(); });
      };
      this.falling = window.setTimeout(this.drop ? fall : start, 84);
    }
    const sky = this.lowSky && this.layout ? { top: this.origin.y / this.dot, height: (this.layout.horizon - 32) * this.layout.dot / this.dot } : undefined;
    drawEnd(g, end, this.game, { pressed, down: falls[this.drop], get: name => picture(name, this.again), again: this.again, phone: this.phone, sky });
  }
  private move(g: CanvasRenderingContext2D, { army, card, piece, text, taken, after }: Move, x: number, y: number, room: number): void {
    if (card) {
      cardSign(g, this.get, card, x, y);
      imprint(g, text, x + 53, y, 21, 'ink');
      return;
    }
    const head = piece && picture(`pieces/symbol-${piece}-${army}`, this.again), small = taken && picture(`pieces/small-${taken}-${army === 'w' ? 'b' : 'w'}`, this.again), wide = room - (piece ? 34 : 0) - (taken ? 32 : 0);
    const two = widthOf(text, 16) > wide && text.includes(' ') ? halves(text) : [text], lines = after ? [text, after] : two.some(line => widthOf(line, 14) > wide) && text.includes(':') ? [text.slice(0, text.indexOf(':'))] : two, high = Math.min(...lines.map(line => sizeFor(line, lines.length > 1 ? 15 : 21, wide, 12)));
    // Centre a single move on the open part of the paper. A pair keeps
    // its two stable columns, including while the second seal arrives.
    if (room > 200) x += Math.max(0, Math.floor((wide - Math.max(...lines.map(line => widthOf(line, high)))) / 2));
    const left = x + (piece ? 34 : 0);
    if (head) pieceSign(g, head, x - 2, y - 15);
    lines.forEach((line, i) => imprint(g, line, left, lines.length > 1 ? y - 9 + i * 18 : y, high, /^check/.test(line) ? 'red' : 'ink'));
    if (small) pieceSign(g, small, left + widthOf(text, high) + 3, (lines.length > 1 ? y - 9 : y) - 11);
  }
  readonly sheath = new Sheath();
  private blade(g: CanvasRenderingContext2D, { slots, rests, pressed }: View, show: (name: keyof typeof PARTS, dx?: number, dy?: number) => void): void {
    const { tray } = this.game.dataset;
    const drawn = tray === 'seal' && slots.some(slot => slot.id === 'end' && slot.main);
    const rival = tray === 'wait' && !slots.length && lightSide(this.game.dataset) === 'rival';
    const closing = this.sheath.at(drawn ? 'drawn' : rival ? 'rival' : 'other', performance.now(), still());
    if (!closing || 'fade' in closing) this.cue?.stop();
    if (drawn && !still()) void this.cue?.warm();
    if (closing) {
      const blade = this.get('sword'), cover = this.get('sword-covered'), cold = this.get('sword-cold');
      if (blade && cover && cold) {
        g.save();
        g.translate(...PARTS.sword);
        drawSheath(g, closing, blade, cover, cold);
        g.restore();
        if ('slide' in closing && closing.onset !== undefined) this.cue?.play(closing.onset);
        this.nextFrame();
        return;
      }
    }
    const down = pressed === 'end' && slots.some(slot => slot.id === 'end'); show(slots.length ? down ? 'sword-down' : 'sword' : rests ? 'sword-cold' : 'sword-covered');
    for (const { id, text, at: [ax, ay, w, h], sign, main, pair } of slots) {
      const dip = pressed === id ? 3 : 0, mid = ay + h / 2 - (id === 'end' ? 4 : 1), metal: Metal = main || pair ? 'gold' : 'silver', icon = sign ? 26 : 0, high = sizeFor(text, id === 'end' ? 29 : main ? 24 : id === 'undo' ? 22 : 19, id === 'end' ? 163 : w - icon - 8), wide = widthOf(text, high);
      if (pair) { imprint(g, text, id === 'end' ? 576 : 414, 876 + (down ? 3 : dip), Math.min(...slots.map(slot => sizeFor(slot.text, 26, 106))), metal, .5); continue; }
      if (id === 'end') { imprint(g, text, 565, mid + dip, high, metal, .5); continue; }
      const from = id === 'undo' ? sign ? 361 : 363 : Math.round(ax + (w - wide - icon) / 2);
      const after = sign === 'next'; if (sign) show(sign, from + (after ? wide + 8 : 0) - PARTS[sign][0], dip); imprint(g, text, from + (icon && !after ? 30 : 0), mid + dip, high, metal);
    }
    // The small gold stone parts the two words. Alone, a word needs no line.
    if (slots.some(slot => slot.id === 'undo') && slots.some(slot => slot.id === 'end')) {
      const cy = 876 + (down ? 3 : 0), cx = slots.some(slot => slot.pair) ? 489 : 481; g.fillStyle = '#71708d'; for (let k = 0; k <= 17; k++) for (const s of [-1, 1]) inkBox(g, cx - 1 + Math.round(k * 4 / 17), cy + s * k, 1, 1); diamond(g, cx, cy, 5, '#f2ae48');
    }
  }
  private crossing = 0;
  /** Both portraits and the sheath use the same paint, even with cards. */
  private nextFrame(): void {
    if (!this.crossing) this.crossing = requestAnimationFrame(() => { this.crossing = 0; this.again(); });
  }
  private readonly portrait = document.createElement('canvas');
  /** The other four Kings and the phone have only the two painted poses.
   * Mix the pictures after the phone has scaled them, so its cache stays still. */
  private portraitAt(name: string, pose: string, image: HTMLImageElement | HTMLCanvasElement) {
    const { level, moving } = turnOf(this.game).at(performance.now());
    if (!moving) return image;
    this.nextFrame();
    const lit = name + (pose === 'check' ? '-check' : '-awake');
    const rest = picture(name + '-rest', this.again), awake = picture(lit, this.again);
    if (!rest || !awake) return image;
    const night = inNight(name + '-rest', rest), smallHand = this.phone && this.hand;
    const canvas = this.portrait;
    if (canvas.width !== image.width || canvas.height !== image.height) { canvas.width = image.width; canvas.height = image.height; }
    mixPoses(canvas.getContext('2d')!, smallHand ? small.shrink(name + '-rest-night', night, 125, 107) : night,
      smallHand ? small.shrink(lit, awake, 125, 107) : awake, level);
    return canvas;
  }
  private king(g: CanvasRenderingContext2D, { king, army, pose, name, metal, power, live, uses, left, pressed, rests }: View, show: (name: keyof typeof PARTS) => void): void {
    const [picked, bright] = NAMES[king] && posed(`kings/${king}-${army}`, pose, this.again) || ['', undefined], dark = rests && pose === 'rest' && picked.endsWith('rest'), file = dark ? `${picked}-night` : picked, art = bright && dark ? inNight(picked, bright) : bright, phone = this.phone;
    const still = art && phone && this.hand ? small.shrink(file, art, 125, 107) : art;
    const image = still && !this.lit ? this.portraitAt(`kings/${king}-${army}`, pose, still) : still;
    if (phone && this.hand) {
      const { x, y, tray, name: at } = small.SMALL, anvil = picture('anvil', this.again), low = !!power; if (image) g.drawImage(image, x, y);
      if (anvil) g.drawImage(small.shrink('anvil', anvil, 138, 52), 0, 0, 138, 17, tray[0], tray[1], 138, 17);
      if (name) imprint(g, name, at[0], at[1], sizeFor(name, 22, 136), metal, .5); if (low) imprint(g, power, at[0], 979 + (pressed === 'power' ? 2 : 0), sizeFor(power, 15, 136), live ? 'gold' : 'cold', .5);
      return;
    }
    if (phone) {
      const [dx, dy] = small.SHIFT.king, anvil = picture('anvil', this.again); if (image) g.drawImage(image, 20 + dx, 730 + dy); if (anvil) g.drawImage(anvil, 0, 0, 172, 20, 13 + dx, 863 + dy, 172, 20);
      small.shade(g, 324, 919, 141, 78, [13, 16, 38], .6); if (name) imprint(g, name, 324, 900, sizeFor(name, 22, 157), metal, .5);
      if (power) imprint(g, power, 324, 938 + (pressed === 'power' ? 2 : 0), sizeFor(power, 18, 160), live ? 'gold' : 'cold', .5);
      if (power && uses > 1) for (let i = 0; i < uses; i++) diamond(g, 324 - (uses - 1) * 5 + i * 10, 955, 3, i < left ? '#ffbc4b' : '#5a4657');
      return;
    }
    if (image && !this.lit) g.drawImage(image, 20, 730);
    if (power) show('anvil');
    else {
      const anvil = picture('anvil', this.again);
      if (anvil) shortAnvil(g, anvil, ...PARTS.anvil);
    }
    if (name) imprint(g, name, 98, 881, sizeFor(name, 22, 157), metal, .5);
    if (!power) return; const y = 910 + (pressed === 'power' ? 2 : 0), high = sizeFor(power, 18, 131), wide = imprint(g, power, 98, y, high, live ? 'gold' : 'cold', .5);
    for (const side of [-1, 1]) if (live) diamond(g, Math.round(98 + side * (wide / 2 + 12)), y, 5, '#ffbc4b', '#fff7b7');
    if (uses > 1) for (let i = 0; i < uses; i++) diamond(g, 98 - (uses - 1) * 5 + i * 10, 924, 3, i < left ? '#ffbc4b' : '#5a4657');
  }
  private rival(g: CanvasRenderingContext2D, { foe, his, hisLive, pressed, foeKing, foePose }: View): void {
    if (this.phone) {
      const [dx, dy] = small.SHIFT.rival, image = foeKing && posed(`rivals/${foeKing}`, foePose, this.again)?.[1]; if (image) this.seat.getContext('2d')!.drawImage(image, dx, dy + (foePose === 'check' ? -8 : 0));
      if (this.lowSky) {
        const y = Math.round(this.origin.y / this.dot);
        if (this.open) {
          if (foe) imprint(g, foe, 177, y + (his ? 36 : 58), sizeFor(foe, 22, 130), 'silver', .5);
          if (his) imprint(g, his, 177, y + 78 + (pressed === 'foe' ? 2 : 0), sizeFor(his, 19, 129), hisLive ? 'gold' : 'cold', .5);
        } else {
          if (foe) imprint(g, foe, 164, y + 45, sizeFor(foe, 27, his ? 215 : 395), 'silver');
          if (his) imprint(g, his, 475, y + 45 + (pressed === 'foe' ? 2 : 0), sizeFor(his, 21, 174), hisLive ? 'gold' : 'cold', .5);
        }
        return;
      }
      const wide = foe ? imprint(g, foe, this.open ? 23 : this.hand ? 14 : 35, 81, sizeFor(foe, 28, this.hand ? 170 : 400), 'silver') : 0; if (!his) return;
      // Below a short name of a person his power keeps off the edge of the phone.
      const size = sizeFor(his, 20, 160); imprint(g, his, Math.max((this.hand ? 14 : 35) + wide / 2, 10 + widthOf(his, size) / 2), 120 + (pressed === 'foe' ? 2 : 0), size, hisLive ? 'gold' : 'cold', .5);
      return;
    }
    // The large King of a painted board is his own picture (giant.ts). Every other King stands here.
    const x = this.open ? 159 : foeKing ? 172 : 179, at = this.open ? 14 : this.hand ? 26 : 38; if (foeKing) { const image = posed(`rivals/${foeKing}`, foePose, this.again)?.[1]; if (image) g.drawImage(image, 0, foePose === 'check' ? -8 : 0); } // his picture in check is drawn lower: here it stays clear of the Rook on a8
    if (foe) imprint(g, foe, x, at, sizeFor(foe, this.open ? 24 : 25, this.open ? 164 : this.hand ? 200 : 400), 'silver'); if (!his) return;
    const by = this.open ? 15 : 0, y = (this.open ? 41 : this.hand ? 56 : 77) + (pressed === 'foe' ? 2 : 0), wide = his === 'Strike' ? 30 : his === 'Flight' ? 32 : his === 'Darkness' ? 35 : 22; if (his === 'Flight') wing(g, x + by, y, !hisLive); else if (his === 'Strike') bolt(g, x + by, y, !hisLive); else if (his === 'Darkness') moon(g, x + 16 + by, y); else diamond(g, x + 8 + by, y, 6, hisLive ? '#ffbc4b' : '#aca6ad', '#fff7b7');
    imprint(g, his, x + wide + by, y, sizeFor(his, 20, this.open ? 118 : 146), hisLive ? 'gold' : 'cold');
  }
  /** Your hand: each card leans a little, and the sword lies before their lower edge. The card that you choose comes to the front (card-front.ts). */
  private fan(g: CanvasRenderingContext2D, { hand, pressed }: View): void {
    const phone = this.phone, up = hand.findIndex(card => card.up && !card.spent && !card.away), { at, front } = phone
      ? { at: hand.map((card, i) => [Math.round(small.FAN.middle + card.seat * small.FAN.step), small.FAN.y + fanDrop(card.seat) - (!card.up ? 0 : i ? 14 : 3)] as const), front: -1 } : this.front.lay(hand);
    for (const i of paintOrder(hand, phone ? up : -1)) {
      const card = hand[i], d = card.seat; if (i === front) continue;
      const face = cardFace(card, this.again), x = at[i][0], y = at[i][1] + (pressed === `card-${i}` && !(phone && card.up) ? 2 : 0);
      // It leans in whole dots, a few columns at a time, so that the picture stays as it is drawn. Its name lies level.
      const lean = phone && card.up ? 0 : d * CARD.lean, half = CARD.wide / 2, top = y - CARD.tall / 2;
      for (const shade of [true, false]) for (let from = 0; from < CARD.wide;) {
        const drop = Math.round((from - half) * lean); let to = from + 1; while (to < CARD.wide && Math.round((to - half) * lean) === drop) to++;
        if (shade) { g.fillStyle = '#110c17'; inkBox(g, x - half + from + 3, top + drop + 6, to - from, CARD.tall - 3); } else g.drawImage(face, from, 0, to - from, CARD.tall, x - half + from, top + drop, to - from, CARD.tall); from = to;
      }
      if (phone && card.up) goldEdge(g, x - half, top, CARD.wide, CARD.tall);
      imprint(g, card.name, x, y + 42, sizeFor(card.name, 18, 110, 12), phone && card.up ? 'gold' : 'silver', .5);
    }
  }
  /** His cards lie open under his name. */
  private theirs(g: CanvasRenderingContext2D, { theirs, pressed, rule }: View): void { this.his.draw(g, theirs, Number(/^his-(\d)/.exec(pressed)?.[1] ?? -1), this.get, rule, this.layout?.cardTrim); }
  private readonly get = (name: string) => picture(name, this.again);
}
const artOf = (id: string) => handPicture(id) ?? (PAINTED as readonly string[]).includes(id) ? `/ui/lands/hand/${handPicture(id) ?? id}.webp` : `/ui/pixel-art/card-${id || 'back'}.webp`;
/** The part of a card picture that the hand shows: the middle 120 dots. */
const cropOf = (art: HTMLImageElement, id: string): Box => { const w = Math.min(120, art.naturalWidth), h = Math.min(84, art.naturalHeight); return [CROP[id] ?? Math.floor((art.naturalWidth - w) / 2), 0, w, h]; };
const block = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, cut: number, ink: string) => { g.fillStyle = ink; for (let k = 0; k < cut; k++) inkBox(g, x + cut - k, y + k, w - 2 * (cut - k), 1); inkBox(g, x, y + cut, w, h - 2 * cut); for (let k = 0; k < cut; k++) inkBox(g, x + k + 1, y + h - cut + k, w - 2 * (k + 1), 1); };
const faces = new Map<string, HTMLCanvasElement>();
/** One card of the hand: its picture, and its name set below it. It keeps its colour at every step of the turn. */
function cardFace({ id }: Card, again: () => void): HTMLCanvasElement {
  const art = picture(artOf(id), again), key = `${id}|${!!art}`, known = faces.get(key); if (known) return known;
  const canvas = document.createElement('canvas'); canvas.width = CARD.wide; canvas.height = CARD.tall; const g = canvas.getContext('2d')!, pale = '#fff2c0', dark = '#0c0b1b';
  block(g, 0, 0, 126, 112, 6, '#0c0815'); block(g, 1, 1, 124, 110, 5, '#c6854d'); block(g, 2, 2, 122, 108, 4, dark);
  if (art) { const [x, y, w, h] = cropOf(art, id); g.drawImage(art, x, y, w, h, 3 + (120 - w) / 2, 3 + (84 - h) / 2, w, h); }
  g.fillStyle = dark; inkBox(g, 3, 87, 120, 22);
  g.fillStyle = pale; inkBox(g, 7, 1, 112, 1); inkBox(g, 1, 5, 1, 26); inkBox(g, 124, 5, 1, 14); g.fillStyle = '#b38456'; inkBox(g, 4, 86, 118, 1);
  for (const x of [4, 121]) diamond(g, x, 4, 4, '#ffbb4c', pale);
  faces.set(key, canvas); return canvas;
}
/** The moon of Darkness beside his name. */
function moon(g: CanvasRenderingContext2D, x: number, y: number): void {
  const disc = (cx: number, cy: number, r: number, ink: string) => { g.fillStyle = ink; for (let k = -r; k <= r; k++) { const w = Math.round(Math.sqrt(r * r + r * .7 - k * k)); inkBox(g, cx - w, cy + k, 2 * w + 1, 1); } };
  disc(x, y, 13, '#160f21'); disc(x, y - 1, 11, '#ffdc84'); disc(x + 4, y - 4, 10, '#211927'); g.fillStyle = '#e8defe'; inkBox(g, x + 4, y - 7, 1, 8); inkBox(g, x + 1, y - 4, 7, 1);
}
/** Lines of at most `room` dots. */
/** The lines of a speech on the wide scroll: each with its place from the middle of the paper. `shift`: how far the middle of the paper rises when it grows upwards for a third line. Below a clock it cannot grow, so there three lines are smaller. */
export function sayOn({ title, body, figure, film, red, line }: Speech, clock = false): { rows: { text: string; at: number; size: number; tone: Metal }[]; middle: number; shift: number } {
  const left = figure ? 280 : 246, right = film ? 620 : 652, room = right - left, middle = Math.round((left + right) / 2), main: Metal = red ? 'red' : !title && partsOf(body) ? 'umber' : 'ink';
  if (!title || !body) {
    const text = title || body, one = fit(text, 21, room, 1, 'strong', line ? 14 : 16); if (lettersOf(text, one.size, 'strong') <= room) return { rows: [{ text, at: 0, size: one.size, tone: main }], middle, shift: 0 };
    const { size } = fit(text, clock ? 16 : 18, room, 2, 'strong', 14), rows = even(text, size, room), step = clock ? rows.length > 2 ? 15 : 17 : size + 3, shift = rows.length > 2 && !clock ? 8 : 0;
    return { rows: rows.map((row, i) => ({ text: row, at: Math.round((i - (rows.length - 1) / 2) * step), size, tone: main })), middle, shift };
  }
  const head = fit(title, 20, room, 1, 'strong', 14).size, one = fit(body, 17, room, 1, 'strong', 15);
  if (lettersOf(body, one.size, 'strong') <= room) return { rows: [{ text: title, at: -11, size: head, tone: main }, { text: body, at: 12, size: one.size, tone: 'umber' }], middle, shift: 0 };
  const { size } = fit(body, clock ? 15 : 16, room, 2, 'strong', 14), rows = even(body, size, room);
  if (clock) return { rows: [{ text: title, at: -15, size: Math.min(head, 16), tone: main }, ...rows.map((text, i) => ({ text, at: i * 15, size, tone: 'umber' as const }))], middle, shift: 0 };
  return { rows: [{ text: title, at: -20, size: Math.min(head, 18), tone: main }, ...rows.map((text, i) => ({ text, at: 1 + i * 18, size, tone: 'umber' as const }))], middle, shift: 8 };
}
const broken = (text: string, high: number, room: number, wideOf = widthOf): string[] => { const rows: string[] = []; /* a number stays with its word */ for (const word of text.split(/(?<!(?:^| )\d) /)) { const longer = rows.length ? `${rows.at(-1)} ${word}` : word; if (rows.length && wideOf(longer, high) <= room) rows[rows.length - 1] = longer; else rows.push(word); } return rows; };
/** The same number of rows, of about the same length: no word stands alone below a full row. */
export function evenRows(text: string, high: number, room: number, wideOf = widthOf): string[] {
  const { length } = broken(text, high, room, wideOf); while (length > 1) { const next = broken(text, high, room - 6, wideOf); if (next.length > length || next.some(row => wideOf(row, high) > room - 6)) break; room -= 6; }
  return broken(text, high, room, wideOf);
}
/** A row of what the match says. The name of the piece in your hand stands in ink before its rule. */
function rule(g: CanvasRenderingContext2D, text: string, x: number, y: number, high: number, metal: Metal): void {
  const parts = partsOf(text); if (!parts) { imprint(g, text, x, y, high, metal); return; }
  imprint(g, parts[0], x, y, high, 'ink'); imprint(g, parts[1], x + widthOf(text, high) - widthOf(parts[1], high), y, high, 'umber');
}
/** Two lines of about the same length. */
export function halves(text: string): string[] {
  const parts = text.split(' '); let best = 1, least = Infinity; for (let i = 1; i < parts.length; i++) { const longer = Math.max(parts.slice(0, i).join(' ').length, parts.slice(i).join(' ').length); if (longer < least) { least = longer; best = i; } }
  return parts.length < 2 ? [text] : [parts.slice(0, best).join(' '), parts.slice(best).join(' ')];
}

let sword: Sword | undefined;
onDrama('handOver', ({ yours }) => { if (!yours) sword?.sheath.pass(performance.now()); });
/** Hangs the sword under this match, or takes it away. */
export function setSword(game: HTMLElement, origin?: { x: number; y: number }, hand = false, dot = 1, layout?: MatchFit): void {
  // Daily cards have a separate place above the board. Keep the goal and its buttons on the sword.
  if (game.dataset.puzzle === 'daily') hand = false;
  const open = hand && !!game.querySelector('.play-his-card');
  if (!origin && sword && !sword.belongsTo(game)) return;
  if (!origin) { if (sword || game.dataset.sword !== undefined) { sword?.end(); sword = undefined; delete game.dataset.sword; delete game.dataset.tasked; delete document.documentElement.dataset.cards; for (const name of [...game.style]) if (name.startsWith('--s-')) game.style.removeProperty(name); } return; }
  const phone = layout ? layout.cols === 585 : dot !== 1;
  const daily = !!game.dataset.puzzle && !hand, trays = game.dataset.puzzle === 'daily'; if (sword?.belongsTo(game) && sword.stands(origin, hand, dot, open, daily, layout) && game.dataset.sword !== undefined) { sword.draw(); return; } sword?.end();
  if (daily) for (const name of taskArt(phone, trays)) picture(name, () => {});
  const places: Record<string, Box> = phone ? daily ? TASK_PLACES : { ...hand ? small.PHONE_HAND : small.PHONE, ...open && HIS_PHONE }
    : { ...hand ? HAND_PLACES : daily ? dailyPlaces(PLACES) : PLACES, ...open && HIS_WINDOW };
  const short = phone && layout && layout.horizon < 300;
  for (const [part, [x, y, w, h]] of Object.entries(places)) {
    const box = { x: x * dot - origin.x, y: y * dot - origin.y, w: w * dot, h: h * dot };
    if (short && part === 'foe') Object.assign(box, {
      x: (daily ? 24 : open ? 109 : 385) * dot - origin.x, y: (daily ? 68 : open ? 78 : 45) * dot - 22, h: 44,
    });
    if (layout?.cardTrim && part === 'cards') box.h -= layout.cardTrim * dot;
    if (short && part === 'cards') {
      const fan = small.rivalFan(origin.y, dot);
      Object.assign(box, { x: fan.x * dot - origin.x, y: fan.y * dot - origin.y, w: 400 * fan.scale * dot, h: 92 * fan.scale * dot });
    }
    if (layout && w && h && !['name', 'words', 'aside'].includes(part)) {
      const width = Math.max(44, box.w), height = Math.max(44, box.h);
      box.x += (box.w - width) / 2; box.y += (box.h - height) / 2;
      box.w = width; box.h = height;
      // In a short laptop window the upper scroll is less than 44px high.
      // Use the space above the cards, keeping the two rows disjoint even
      // when the clock takes a line of the scroll.
      if (layout.wide && open) {
        const row = Math.max(44, HIS_WINDOW.cards[1] * dot);
        if (part === 'back' || part === 'moves' || part === 'foe') { box.y = -origin.y; box.h = row; }
        if (part === 'back') box.x = HIS_WINDOW.moves[0] * dot - origin.x - width;
        if (part === 'cards') { box.h -= row - y * dot; box.y = row - origin.y; }
      }
      if (phone && hand && part === 'back') box.y = Math.min(box.y, 914 * dot - origin.y - height, 988 * dot - origin.y - 2 * height);
      if (phone && hand && part === 'moves') box.y = Math.min(914 * dot - origin.y, 988 * dot - origin.y - height);
    }
    for (const [side, value] of Object.entries(box)) game.style.setProperty(`--s-${part}-${side}`, `${value}px`);
  }
  if (daily) game.dataset.tasked = !phone && trays ? '' : 'full'; else delete game.dataset.tasked; game.dataset.sword = hand ? 'hand' : ''; document.documentElement.dataset.cards = 'new'; game.style.setProperty('--s-dot', String(dot)); game.style.setProperty('--s-step', `${(phone ? small.FAN.step : CARD.step) * dot}px`); sword = new Sword(game, origin, hand, dot, open, daily, layout); sword.begin(); (phone ? readyEndPhone : readyEnd)(game.dataset.land ?? '', name => picture(name, () => {}));
}


/** When there is no power to name, finish the ledge just below the King's
 * name. The lip above it is the original anvil. */
function shortAnvil(g: CanvasRenderingContext2D, anvil: CanvasImageSource, x: number, y: number): void {
  g.drawImage(anvil, 0, 0, 172, 9, x, y, 172, 9);
  const band = (at: number, inset: number, length: number, ink: string) => {
    g.fillStyle = ink;
    g.fillRect(x + inset, y + at, 172 - 2 * inset, length);
  };
  band(9, 2, 17, '#1b1324');
  for (let i = 0; i < 7; i++) band(26 + i, 3 + i * 2, 1, '#1b1324');
  band(31, 17, 1, '#644045');
  band(32, 20, 1, '#311e31');
  band(33, 23, 2, '#110e20');
  band(30, 27, 1, '#aa7245');
  band(30, 53, 1, '#edbd76');
  band(31, 74, 1, '#fadd99');
  for (let i = 0; i < 5; i++) band(32 + i, 79 + i, 1, '#130f1d');
  diamond(g, x + 85, y + 32, 3, '#c38342', '#ffda87');
}
