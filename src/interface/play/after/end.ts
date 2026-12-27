import { drawOnlineWays, type OnlineWay } from './online-end';
import { setDial } from './dial';
import './after.css';
import { fit, isReady, ready, widthOf, write } from '../page/letters';
import { drawEndPhone } from './end-phone';
import { edge } from '../../../render/lands/light';
import { endInStone } from '../../../render/lands/stone';
import { reducedMotion } from '../fx';
import { resultText } from '../texts';


export interface End { online?: OnlineWay[]; title: string; lines: readonly string[]; hangs: string; /** The time of the winner, when you lost on time. */ time?: string; links: readonly { id: string; text: string; sign?: 'end-home' | 'end-rewind' | 'end-share' }[]; next: string }
export type Outcome = 'win' | 'loss' | 'draw';
export const LANDS = ['flame', 'frost', 'mud', 'shadow', 'spirit', 'stratus'] as const;
const LATE = resultText('', true, 0, 0, true).cause;
/** A King says it himself: “Your time ran out. The match is mine.” The decree tells it without him. */
const plain = (line = '') => line.startsWith(`“${LATE}`) ? line.replace(/^“[^”]*”/, LATE) : line;
/** The land whose parts an ending shows. The match calls two lands by another name than their parts. */
export const landOf = (land = 'flame'): string => { const name = land === 'sky' ? 'stratus' : land === 'earth' ? 'mud' : land; return (LANDS as readonly string[]).includes(name) ? name : 'flame'; };
/** The cloth on the decree, and the middle of the words beside it. */
interface Crest { name?: string; at: readonly [x: number, y: number]; mid: number }
export function crestOf({ hangs, lines }: Pick<End, 'hangs' | 'lines'>, outcome: Outcome): Crest {
  if (outcome === 'draw') return { name: 'draw', at: [66, 0], mid: 441 };
  if (outcome === 'loss' && lines.some(line => plain(line).startsWith(LATE))) return { name: 'lose-time', at: [60, 0], mid: 460 };
  const name = hangs.replace(/^ends\//, ''); return name ? { name, at: [82, 2], mid: outcome === 'loss' ? 438 : 415 } : { at: [0, 0], mid: 359 };
}
/** What the decree says. A match that ended without a mate on the board needs no second line about the winner: how it ended says it. */
export function wordsOf({ title, lines, online }: Pick<End, 'title' | 'lines' | 'online'>, outcome: Outcome): { title: string; said?: string; why?: string } {
  if (online) return { title, said: lines[0], why: lines[1] };
  if (outcome === 'loss' && lines.length === 3) return { title, said: lines[2], why: plain(lines[1]) };
  const last = plain(lines.at(-1)); if (outcome === 'win' ? lines.length > 1 : outcome === 'loss' && ![LATE, resultText('', true, 0).cause].some(start => last.startsWith(start))) return { title, said: lines[0], why: lines[1] };
  const [, first, rest] = /^(.+?\.) (.+)$/.exec(last) ?? []; return { title, said: first ?? last, why: rest };
}
/** The ways on the paper: [the sign, its word]. A longer word in the middle takes room from its neighbours; without a middle way the two others share the paper. */
const WAYS = { short: { at: [[151, 190], [278, 315], [450, 489]], rules: [264, 435], ends: [258, 429, 566] }, long: { at: [[155, 183], [260, 287], [482, 508]], rules: [248, 471], ends: [244, 467, 566] }, two: { at: [[203, 242], [278, 315], [416, 455]], rules: [354], ends: [350, 350, 566] } } as const;
/** Which of them stands here. The places of the real buttons follow it (after.css). */
export const waysOf = (links: End['links']): keyof typeof WAYS => { const middle = links.find(({ id }) => id === 'to-past'); return !middle ? 'two' : /* A finished match that opens again asks before the letters are there; they draw the page once more. */ isReady() && widthOf(middle.text, 20, 'strong') > WAYS.short.ends[1] - WAYS.short.at[1][1] ? 'long' : 'short'; };
/** The next match in the letters of the blade. A second crown and a draw name no side, as in the picture; a listener still hears it. */
export const nextOf = ({ hangs, next }: Pick<End, 'hangs' | 'next'>, outcome: Outcome): string => outcome === 'draw' || hangs.includes('ghost') ? next.replace(/ as (White|Black)$/, '') : next;

type Get = (name: string) => HTMLImageElement | undefined;
/** Asks for the letters and for the parts of this land before the match ends. */
export function readyEnd(land: string, get: Get): void { void ready().catch(() => {}); for (const name of partsOf(land, 'win')) get(name); }
function partsOf(land: string, outcome: Outcome): { ties: string; sword: string; decree: string; paper: string } & Iterable<string> {
  const lost = outcome === 'loss' ? '-lost' : '', own = landOf(land) === 'flame' ? '' : landOf(land);
  const parts = { ties: own || lost ? `ends/ties-${own || 'flame'}${lost}` : 'end-chains', sword: own || lost ? `ends/sword-${own || 'flame'}${lost}` : 'sword', decree: lost ? 'ends/decree-lost' : 'decree', paper: lost ? 'ends/scroll-lost' : 'scroll' };
  return Object.assign(parts, { [Symbol.iterator]: () => Object.values(parts)[Symbol.iterator]() });
}
/** After a loss the light goes out of the board in eight steps, while the decree falls (after.css cools the land behind it in the same time); after a draw it goes out a little. It comes back with the next match. */
const COOL = { ms: 640, steps: 8, loss: 1, draw: .42 } as const;
let cooled: HTMLElement | undefined, ended: HTMLElement | undefined;
function cool(game: HTMLElement, most: number): void {
  if (cooled === game && edge.cool) return; cooled = game; const from = performance.now(), still = reducedMotion();
  const part = () => still ? 1 : Math.min(1, Math.ceil((performance.now() - from) / COOL.ms * COOL.steps) / COOL.steps);
  edge.cool = () => { if (game.isConnected && game.hasAttribute('data-ends')) return most * part(); if (!game.isConnected || part() === 1) edge.cool = undefined; return 0; };
  const step = () => { edge.ask?.(); if (part() < 1) setTimeout(step, COOL.ms / COOL.steps); }; step(); setTimeout(() => edge.ask?.(), still ? 60 : COOL.ms + 60);
}
/** What the decree and the lower paper hang on. Flame has one picture for the lower chains and none above; every other land has a sheet of four. */
const tiesOf = (name: string, get: Get) => /ties-flame|end-chains/.test(name) ? undefined : get(name);
function topTies(pen: CanvasRenderingContext2D, ties?: HTMLImageElement): void { if (ties) { pen.drawImage(ties, 0, 166, 52, 44, 18, 0, 52, 44); pen.drawImage(ties, 86, 166, 52, 44, 650, 0, 52, 44); } }
function lowTies(pen: CanvasRenderingContext2D, name: string, ties: HTMLImageElement | undefined, get: Get): void {
  if (ties) { pen.drawImage(ties, 0, 0, 86, 166, 84, 716, 86, 166); pen.drawImage(ties, 86, 0, 86, 166, 546, 716, 86, 166); } else if (!name.includes('ties-') || name.includes('flame')) { const image = get(name); if (image) pen.drawImage(image, 121, 716); }
}
function swordOf(pen: CanvasRenderingContext2D, name: string, low: number, get: Get): void { const image = get(name === 'sword' && low ? 'sword-down' : name); if (image) pen.drawImage(image, name === 'sword' ? 110 : 104, (name === 'sword' ? 832 : 828) + low); }
/** The decree with another cloth, for a page that opens from the ending (look.ts). */
export function drawTop(pen: CanvasRenderingContext2D, land: string, outcome: Outcome, get: Get, cloth: string): void {
  const parts = partsOf(land, outcome); for (const [name, x, y] of [[parts.decree, 24, outcome === 'loss' ? 8 : 9], [cloth, 82, 2]] as const) { const image = get(name); if (image) pen.drawImage(image, x, y); } topTies(pen, tiesOf(parts.ties, get));
}
/** The lower chains and the sword of an ending, without the paper. `bare`: the blade is out. */
export function drawBottom(pen: CanvasRenderingContext2D, land: string, outcome: Outcome, get: Get, bare: boolean, low = 0): void {
  const parts = partsOf(land, outcome === 'draw' ? 'win' : outcome); lowTies(pen, parts.ties, tiesOf(parts.ties, get), get); if (bare) swordOf(pen, parts.sword, low, get); else { const image = get('sword-covered'); if (image) pen.drawImage(image, 110, 832); }
}
/** Draws the page. `down` is how far the decree still has to fall, `pressed` the way under a finger. */
export function drawEnd(pen: CanvasRenderingContext2D, end: End, game: HTMLElement, { pressed, down, get, again, phone, sky }: { pressed: string; down: number; get: Get; again: () => void; phone?: boolean; sky?: { top: number; height: number } }): void {
  const outcome = (game.querySelector<HTMLElement>('.play-result')?.dataset.outcome ?? 'win') as Outcome, lost = outcome === 'loss', land = game.dataset.land ?? 'flame', parts = partsOf(land, outcome), ties = tiesOf(parts.ties, get);
  if (game !== ended) { ended = game; endInStone(game); setTimeout(() => edge.ask?.(), 60); } if (outcome !== 'win') cool(game, COOL[outcome]);
  if (phone) { drawEndPhone(pen, end, outcome, game.dataset.land, { pressed, down: down * 2, get, again, sky }); return; }
  const show = (name: string, x: number, y: number) => { const image = get(name); if (image) pen.drawImage(image, x, y); }, letters = isReady(); if (!letters) void ready().then(again, () => {});
  const crest = crestOf(end, outcome), { title, said, why } = wordsOf(end, outcome), room = crest.name ? 2 * Math.min(crest.mid - (outcome === 'draw' ? 272 : 215), 637 - crest.mid) : 540;
  pen.save(); pen.translate(0, down); show(parts.decree, 24, lost ? 8 : 9); if (crest.name) show(`ends/${crest.name}`, ...crest.at); if (crest.name === 'lose-time') setDial(pen, crest.at, end.time ?? '');
  if (letters) {
    // How it ended stands in one line, or in two smaller ones when it is long.
    const high = why || !said ? 36 : 32, rows = said && !why ? fit(said, 24, room, 1, 'strong', 19) : undefined, two = rows && widthOf(rows.lines[0], rows.size, 'strong') > room ? fit(said!, 19, room, 2, 'strong') : undefined;
    write(pen, title, { face: 'strong', size: fit(title, high, 351, 1, 'strong').size, tone: 'ink', x: crest.mid, y: why || !said ? lost ? 45 : 47 : two ? 48 : 54 });
    if (two) two.lines.forEach((row, i) => write(pen, row, { face: 'strong', size: two.size, tone: '#522937', x: crest.mid, y: 87 + 22 * i }));
    else if (said) write(pen, said, why ? { face: 'strong', size: fit(said, lost ? 20 : 21, room, 1, 'strong').size, tone: 'ink', x: crest.mid, y: lost ? 78 : 81 } : { face: 'strong', size: fit(said, 24, room, 1, 'strong').size, tone: '#522937', x: crest.mid, y: 97 });
    // A long reason stands in two smaller lines: one would run over the portrait and off the paper.
    if (why) { const one = fit(why, 17, room, 1, 'strong'), set = widthOf(why, one.size, 'strong') > room ? fit(why, 15, room, 2, 'strong') : one; /* A long line moves aside: it never touches the cloth. */ const x = crest.name && !lost ? Math.max(crest.mid, 222 + Math.ceil(Math.max(...set.lines.map(row => widthOf(row, set.size, 'strong'))) / 2)) : crest.mid; set.lines.forEach((row, i) => write(pen, row, { face: 'strong', size: set.size, tone: 'umber', x, y: 107 + 15 * i - (set.lines.length > 1 ? 6 : 0) })); }
  }
  topTies(pen, ties);
  pen.restore(); lowTies(pen, parts.ties, ties, get);
  show(parts.paper, lost ? 113 : 114, lost ? 742 : 743);
  if (letters && end.online) drawOnlineWays(pen, end.online, false);
  const form = waysOf(end.links), ways = WAYS[form];
  for (const { id, text: word, sign } of end.links) {
    const n = ['to-home', 'to-past', 'to-share'].indexOf(id), [at, label] = ways.at[n], dip = pressed === id ? 2 : 0;
    const from = sign ? label : at;
    if (sign) show(sign, at, { 'end-home': 778, 'end-rewind': 780, 'end-share': 777 }[sign] + dip);
    if (letters) write(pen, word, { face: 'strong', size: fit(word, form === 'long' ? 18 : 20, ways.ends[n] - from, 1, 'strong').size, tone: 'ink', x: from, y: 785 + dip, anchor: 0 });
  }
  if (end.links.length > 1) for (const x of ways.rules) { pen.fillStyle = '#b78760'; pen.fillRect(x, 775, 1, 23); if (!lost) pen.fillRect(x - 1, 785, 3, 1); }
  const low = pressed === 'to-next' ? 3 : 0, next = nextOf(end, outcome), wide = outcome === 'draw' ? 176 : 292;
  if (outcome === 'draw') show('ends/swords-draw', 28, 834 + low); else swordOf(pen, parts.sword, low, get);
  if (letters) write(pen, next, { face: 'strong', size: fit(next, outcome === 'draw' ? 27 : lost ? 24 : 26, wide, 1, 'strong').size, tone: 'gold', x: outcome === 'draw' ? 359 : 398, y: 877 + low });
}
