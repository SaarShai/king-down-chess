import { lessonText } from '../lesson-words';
/**
 * The lesson clip on a page of the Guide. The clip takes the place of the small board, and "Try it" brings that board back.
 * It plays three times and rests: a tap stops it or plays it again. Reduced motion has three stills, one for each tap.
 * Pixel only: its figures are the figures of that board. A page without a clip, or without its pictures, keeps the small board.
 */
import { guidePromotion } from '../../promotion-text';
import type { PromotionSet } from '../../rules/rules';
import { CLIPS } from './clips';
import { deathTouchClip } from './powers';
import { WIPE, compile, type Clip } from './script';
import { WIDTH, clipView, heightOf, picturesOf, stillsOf, type Art } from './draw';
import { TURNS } from './turns';
import { markTried, tried } from './tried';
import { yourTurn, type Board } from './your-turn';
import { loadPixelArt } from '../../render/pixel/PixelBoardSheet';
import './lesson.css';

type Part = readonly [id: string, name?: string, /** the sentence below this clip, if the page's own sentence says something else */ line?: string, standardPromotion?: boolean];
/** An entry of the Guide: `piece/A` Archer, `power/IceWall` Ice Wall, `card/Vault` Hop. */
export interface Entry { id: string; name: string; deathTouchReach?: boolean }
/** Pages with two or three clips, each with a short name on its button. Any other page takes the clip with its own name, so a new clip needs no line here. */
const OWN: Record<string, readonly Part[]> = {
  'power/Mercy': [['shelter', 'Your pieces', lessonText('power/Mercy')!.second], ['mercy', 'Your King']],
  'power/Darkness': [['darkness', 'Your pawns'], ['dusk', 'Their pawns', lessonText('rule/dusk')!.line],
    ['nightking', 'Your King', lessonText('rule/nightking')!.line]],
  'piece/M': [['maester', 'Any piece'], ['kingswap', 'Your King', lessonText('rule/maester')!.line]],
};
const key = (s: string) => s.replace(/\W/g, '').toLowerCase();
/** The clips of a page. A power starts at its medal and a card at its card, so neither takes the clip of the other. */
export function clipsOf({ id, name }: Entry): readonly Part[] {
  if (OWN[id]) return OWN[id].filter(([part]) => CLIPS.some(c => c.id === part));
  const [section, own] = id.split('/'), names = [key(name), key(own)];
  const clip = CLIPS.find(c => (names.includes(key(c.id)) || names.includes(key(c.name))) && (section === 'piece' || c.mode === section + 's'));
  return clip ? [[clip.id]] : [];
}
/** The lines of "The match": a line opens its clip. The lines with a sign come first, and the others wait behind "More rules", where the clip of any new rule stands with its name. */
function matchRule(id: string) {
  const { line, second } = lessonText('rule/' + id)!;
  return second ? line + ' ' + second : line;
}
const LINES: readonly (readonly [icon: string, clip: string, line: string])[] = [
  ['king', 'check', matchRule('check')],
  ['end', 'turn', matchRule('undo')],
  ['king', 'draw', matchRule('draw')],
  ['three', 'repeat', matchRule('repetition')],
  ['fire', 'firewall', matchRule('firewall')],
  ['circle', 'shelter', matchRule('shelter')],
  ['', 'cards', matchRule('cards')],
  ['', 'free', matchRule('turn')],
  ['', 'rest', matchRule('rest')],
  ['', 'promotion', guidePromotion().line],
  ['', 'crown', matchRule('crown')],
  ['', 'clock', matchRule('clock')],
  ['', '', matchRule('time')],
  ...['chess', 'move', 'checkmate', 'lineup', 'castling', 'en-passant', 'guard', 'archer', 'beast', 'maester', 'paladin', 'push', 'ogre', 'pawn-limit', 'power', 'dusk', 'nightking', 'finish', 'material']
    .map(id => ['', '', matchRule(id)] as const),
  ['', '', matchRule('fifty')],
  ['', '', matchRule('card')],
];
/** Every rule of a match, one line each. */
export const matchLines = (promotion = guidePromotion().line): string[] => LINES.map(([, clip, line]) => clip === 'promotion' ? promotion : line);
/** The clips of rules: they belong to no piece, power or card. */
export function ruleClips(entries: readonly Entry[]): readonly Clip[] {
  const taken = new Set(entries.flatMap(e => clipsOf(e).map(([id]) => id)));
  return CLIPS.filter(c => !taken.has(c.id));
}
/** Twenty-five pictures a second: enough for drawn frames, and half the work of the screen's own rate. */
const STEP = 40, PASSES = 3;

/** A bad line can leave a picture without an answer: then the page takes the small board, and the next page asks again. */
const LATE = 10_000;
const inTime = <T>(coming: Promise<T>, stop = () => {}): Promise<T> => { let late: ReturnType<typeof setTimeout>; return Promise.race([coming, new Promise<never>((_, no) => { late = setTimeout(() => { no(new Error('No answer')); stop(); }, LATE); })]).finally(() => clearTimeout(late)); };
const loaded = new Map<string, Promise<HTMLImageElement>>();
const load = (url: string) => {
  let image = loaded.get(url);
  if (!image) {
    const fresh = new Image(); fresh.src = url;
    // The hanging request ends too, or the browser joins the next one to it.
    loaded.set(url, image = inTime(fresh.decode().then(() => fresh), () => { fresh.src = ''; })); image.catch(() => loaded.delete(url));
  }
  return image;
};
/** The figures of the board itself, in the small file that the match has too (the whole picture is 277 KB more), and the paintings of cards and medals. */
export async function artFor(names: readonly string[]): Promise<Art> {
  const [sheet, ...pictures] = await Promise.all([inTime(loadPixelArt()), ...names.map(name => load(`/ui/pixel-art/${name}.webp`))]);
  return { sheet, picture: name => pictures[names.indexOf(name)] };
}

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const n = document.createElement(tag); n.className = cls; n.textContent = text; return n; };
const press = (label: string, fn: () => void, cls = '') => { const b = node('button', cls, label); b.type = 'button'; b.onclick = fn; return b; };

/** The clip plays, the player acts on its board, or the player has done it. */
type Phase = 'clip' | 'turn' | 'done';
/** The clip of an entry alone, for the small window of a match (play/clip-window.ts). `said`: the sentence that belongs to the chosen clip. */
export function clipBox(entry: Entry, still: () => boolean, fail: () => void, said: (line?: string) => void): HTMLElement | null {
  const clips = clipsOf(entry);
  return clips.length ? player(clips, still, fail, ([, , line]) => said(line), undefined, entry.deathTouchReach).box : null;
}
interface Player { box: HTMLElement; choose(i: number): void; /** The clip has a turn for the player */ turns(): boolean; /** The player acts now */ act(): void; /** The same turn once more */ again(): void; focus(): void }

/** The player of one page: its box, and a way to choose a clip. `still` says if the reader wants no motion; `fail` runs when a picture does not load. With `phase`, the player acts on the board of each clip that has a turn. */
function player(list: readonly Part[], still: () => boolean, fail: () => void, chosen = (_: Part) => {}, phase?: (now: Phase, clip: string) => void, deathTouchReach?: boolean): Player {
  const open = ([id, , , standardPromotion]: Part) => {
    const source = id === 'deathtouch' ? deathTouchClip(deathTouchReach) : CLIPS.find(c => c.id === id)!;
    const clip = standardPromotion ? { ...source, promotionSet: 'standard' as const } : source;
    const script = compile(clip);
    return { clip, script, high: heightOf(script) };
  };
  const box = node('section', 'clip'), place = node('div', 'clip-place'), stage = press('', tap, 'clip-stage'), canvas = node('canvas'), marks = node('span', 'clip-steps');
  const sheet = document.createElement('canvas'), pen = canvas.getContext('2d')!;
  let now = 0, part = open(list[0]), view: ReturnType<typeof clipView> | undefined, at = 0, last = 0, drawn = -1, step = 0, scale = 1, running = 0, rest = false, seen = false, asked = false, art: Art | undefined, live: Board | undefined;
  marks.append(node('i'), node('i'), node('i')); marks.setAttribute('aria-hidden', 'true'); stage.append(canvas, marks);
  const turns = () => !!phase && part.clip.id in TURNS;
  const choose = (i: number) => { now = i; part = open(list[i]); chosen(list[i]); start(); };
  if (list.length > 1 && list[0][1]) {
    const names = node('div', 'clip-names');
    names.append(...list.map(([, name], i) => press(name!, () => choose(i)))); box.append(names);
  }
  place.append(stage); box.append(place);
  /** The board of the clip is the player's now: the gold bar takes the last picture of the clip away. */
  function act(): void {
    if (live || !turns()) return; if (!view || !art) { asked = true; return; } const { id } = part.clip; // the pictures are still on their way: the turn starts with them
    live = yourTurn({ id, deathTouchReach: part.clip.deathTouchReach, art, sheet, show: () => paint(), still, done: () => { markTried(id); phase!('done', id); } });
    stage.inert = true; place.append(live.box); live.fit(zoomed); rest = false; say(); phase!('turn', id); run(); for (const part of [box, place]) part.scrollIntoView({ block: 'nearest' }); // on a small phone "Try it" can stand below the picture
  }

  function draw(t: number, posed = false): void {
    if (!view) return;
    view.renderAt(t, posed); paint();
  }
  function paint(): void { pen.imageSmoothingEnabled = false; pen.drawImage(sheet, 0, 0, canvas.width, canvas.height); }
  let zoomed = 1;
  /** One art pixel is a whole number of screen pixels. A narrow phone has no room for that: there the picture is drawn double and the browser makes it smaller. */
  function fit(): void {
    const page = stage.closest('.fg-folio, .clip-window'), dpr = devicePixelRatio || 1; if (!page || !stage.clientWidth) return;
    // The sentence and "Try it", or the first lines of "The match", stay in view below the clip. On a wide page they stand beside it.
    const below = page.matches('.clip-window') ? 150 : matchMedia('(min-width: 46.01em)').matches ? 40 : page.matches('.clip-match') ? 200 : 132, spare = innerHeight - stage.getBoundingClientRect().top - (getComputedStyle(box).position === 'sticky' ? 0 : page.scrollTop) - below - (still() ? 28 : 0);
    const room = Math.min(stage.clientWidth + 6, Math.max(innerHeight > 480 ? 241 : 180, spare * WIDTH / part.high)); // a phone on its side shows the whole board
    const whole = Math.max(1, Math.floor(room * dpr / WIDTH)) / dpr, soft = whole < 1 && whole < .85 * Math.min(1, room / WIDTH), zoom = soft ? Math.min(1, room / WIDTH) : whole;
    canvas.style.width = `${WIDTH * zoom}px`; canvas.style.height = `${part.high * zoom}px`; stage.style.height = `${part.high * zoom + (still() ? 28 : 0)}px`;
    scale = soft ? 2 : 1; canvas.toggleAttribute('data-soft', soft); zoomed = zoom; live?.fit(zoom);
    if (canvas.width !== WIDTH * scale || canvas.height !== part.high * scale) { canvas.width = WIDTH * scale; canvas.height = part.high * scale; if (live) paint(); else show(); }
  }
  /** Draw the moment that the clip is at. */
  function show(): void { if (still()) draw(stillsOf(part.script)[step], true); else if (rest && at === 0) draw(stillsOf(part.script)[2], true); else draw(at); drawn = -1; }
  function say(): void {
    const calm = still(); marks.hidden = !calm; marks.toggleAttribute('data-off', !!live); [...marks.children].forEach((m, i) => m.toggleAttribute('data-on', i === step)); stage.toggleAttribute('data-rest', rest && !calm);
    stage.setAttribute('aria-label', calm ? `${part.clip.name}, picture ${step + 1} of 3. Next picture` : `${rest ? 'Play' : 'Stop'} the ${part.clip.name} clip`);
    box.querySelectorAll('.clip-names button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === now)));
  }
  function tap(): void {
    if (still()) { if (step === 2 && turns()) { act(); live?.focus(); return; } step = (step + 1) % 3; show(); say(); return; }
    rest = !rest; say(); run();
  }
  /** Play the chosen clip from its first picture. */
  function start(): void {
    live?.close(); live = art = undefined; stage.inert = asked = false; at = step = 0; rest = false; view = undefined; say(); fit(); phase?.('clip', part.clip.id);
    const mine = part; void artFor(picturesOf(mine.clip)).then(a => { if (part !== mine) return; art = a; view = clipView(sheet, mine.script, a); fit(); show(); run(); if (asked) act(); }, () => { if (box.isConnected) fail(); });
  }
  function run(): void { if (!running && seen && view && !rest && (!still() || live?.busy())) { last = performance.now(); running = requestAnimationFrame(tick); } }
  function tick(now: number): void {
    running = 0; if (!view || !seen || rest || !box.isConnected || still() && !live?.busy()) return; // the reader can stop all motion in the middle of a move: that move still ends
    const gone = Math.min(100, now - last); if (live) { if (gone >= STEP) { last = now; live.tick(gone); } running = requestAnimationFrame(tick); return; }
    at += gone; last = now; if (turns() && at >= part.clip.ms - WIPE) { act(); if (live) return; }
    if (at >= part.clip.ms * PASSES) { at = 0; rest = true; show(); say(); return; }
    const frame = Math.floor(at / STEP); if (frame !== drawn) { drawn = frame; draw(frame * STEP); }
    running = requestAnimationFrame(tick);
  }
  // Both observers end with the page: they hold nothing but the box.
  new IntersectionObserver(all => { seen = all.at(-1)!.isIntersecting; run(); }).observe(stage);
  // Resizing the stage changes the observed box. Fit it after the observation cycle.
  new ResizeObserver(() => requestAnimationFrame(fit)).observe(box);
  if (phase) place.addEventListener('click', run); // motion is back, and nothing ran
  start(); return { box, choose, turns, act, again: () => live?.again(), focus: () => live?.focus() };
}

/** The clips of a page that the player can do. */
const doable = (entry: Entry) => clipsOf(entry).map(([id]) => id).filter(id => id in TURNS);
/** The page after this one: the item that builds on it, or the first one after that which the player has not done. */
export function nextPage(clip: string, entries: readonly Entry[], done = tried): string {
  const first = TURNS[clip].next; let id = first;
  for (let i = 0; i < entries.length; i++) { const entry = entries.find(e => e.id === id), clips = entry ? doable(entry) : []; if (!clips.length || !clips.every(done)) return id; id = TURNS[clips.at(-1)!].next; }
  return first;
}

/** Put the clip of an entry on its finished page. A page about the rival's side never says "your", so there a page with "Your pawns" and "Your King" keeps the small board. "Try it" shows the small board of the page, and "Watch demo" on that board shows the clip again. With `open`, the player tries it on the board of the clip, and "Next" opens another page. */
export function lesson(entry: Entry, page: HTMLElement, still: () => boolean, rival = false, open?: (entry: string | undefined) => void, entries: readonly Entry[] = []): void {
  const { id } = entry, clips = clipsOf(entry); if (!clips.length || rival && clips.length > 1) return;
  const body = page.querySelector<HTMLElement>('.fg-detail-body')!, copy = body.querySelector('.fg-copy')!, demo = body.querySelector<HTMLElement>('.fg-demo')!, notes = copy.querySelector('.fg-notes');
  let ready = true, index = 0; // without its pictures the page keeps the small board, and "Watch" plays on that board
  const words = page.querySelector('.fg-headline')!.lastChild as Text, own = words.data; let said = clips[0][2] ?? own;
  const watch = (on: boolean) => { page.toggleAttribute('data-clip', on); words.data = on ? said : own; page.scrollTop = 0; };
  const go = press('Try it', () => { if (view.turns()) { view.act(); return; } watch(false); demo.querySelector<HTMLElement>('.fg-board [tabindex="0"]')?.focus({ preventScroll: true }); }, 'clip-try');
  // The words of the page stand below the clip: the picture says it first.
  const line = page.querySelector('.fg-headline')!, cost = id.startsWith('power/') && page.querySelector('.fg-cost'); if (cost) line.prepend(cost, ' ');
  copy.append(line, ...copy.querySelectorAll('.fg-missing'));
  if (id.startsWith('piece/')) page.prepend(copy.querySelector('.fg-identity')!);
  if (notes) { const rules = node('details', 'clip-rules'); rules.append(node('summary', '', 'Full rules'), notes); body.append(rules); reveal(rules, () => notes); }
  demo.addEventListener('click', event => {
    const play = (event.target as HTMLElement).closest('.fg-play'); if (!ready || !play || !/^(Watch|Replay)$/.test(play.textContent!)) return;
    event.stopImmediatePropagation(); watch(true); go.focus({ preventScroll: true });
  }, true);
  // One place under the words: "Try it", then "Watch again", then the two ways on. Its height never changes.
  const slot = node('div', 'clip-go'), acts = !rival && !!open && doable(entry).length > 0; slot.append(go); copy.after(slot);
  function phase(now: Phase, clip: string): void {
    const held = slot.contains(document.activeElement) || now === 'done' && !!document.activeElement?.closest('.turn-board'), before = clip in TURNS && tried(clip);
    go.toggleAttribute('data-tried', before); go.setAttribute('aria-label', before ? 'Try it, done before' : 'Try it');
    const since = performance.now(); // "Watch again" comes under the finger that pressed "Try it" or "Again": the second tap of a quick pair is not for it
    const again = press(now === 'done' ? 'Again' : 'Watch again', () => { if (now === 'done') { view.again(); phase('turn', clip); } else if (performance.now() - since > 400) view.choose(index); }, 'clip-quiet');
    const more = clips.findIndex(([part], i) => i > index && part in TURNS), next = press('Next', () => { if (more > 0) view.choose(more); else { const to = nextPage(clip, entries); open!(to === 'match' ? undefined : to); } }, 'clip-try');
    slot.toggleAttribute('data-two', now === 'done'); slot.replaceChildren(...now === 'clip' ? [go] : now === 'turn' ? [again] : [again, next]); if (held && now === 'turn') view.focus(); else if (held) (now === 'done' ? next : go).focus({ preventScroll: true });
    // On a small page the two buttons come into view below the words, and cover none of them.
    if (now === 'done') slot.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' });
  }
  const view = player(clips, still, () => { ready = false; watch(false); }, ([part, , line]) => { index = clips.findIndex(([c]) => c === part); words.data = said = line ?? own; }, acts ? phase : undefined, entry.deathTouchReach);
  body.before(view.box); watch(true);
}

/** The lines that open stand below the edge of the page: bring the first of them into view. */
const reveal = (rules: HTMLDetailsElement, first: () => Element | null | undefined) => rules.addEventListener('toggle', () => { if (rules.open) first()?.scrollIntoView({ block: 'nearest' }); });

/** What a player asks about a match: lines, and one clip that shows the line that the player taps. Paper has the lines alone. */
export function matchPage(entries: readonly Entry[], pixel: boolean, still: () => boolean, set?: PromotionSet, first?: string): HTMLElement {
  const page = node('article', 'fg-folio clip-match'), list = node('ul', 'clip-lines'), others = ruleClips(entries).filter(c => !LINES.some(([, id]) => id === c.id));
  page.tabIndex = 0; page.setAttribute('aria-label', 'The match'); page.append(list);
  const more = node('details', 'clip-rules'), rest = node('ul', 'clip-lines'); more.append(node('summary', '', 'More rules'), rest); reveal(more, () => rest.children[2] ?? rest.lastElementChild);
  const row = (icon: string, inside: Node | string) => { const li = node('li'); li.dataset.icon = icon; li.append(inside); (icon ? list : rest).append(li); };
  const promotion = guidePromotion(set), lines = matchLines(promotion.line);
  const plain = () => {
    list.replaceChildren(); rest.replaceChildren();
    LINES.forEach(([icon], i) => row(icon, lines[i]));
    more.open = first === 'promotion';
    page.append(more);
  };
  if (!pixel) { plain(); return page; }
  const rows = [...LINES.map(([icon, id], i) => [icon, id, lines[i]] as const), ...others.map(c => ['', c.id, c.name] as const)], shown = rows.filter(([, id]) => CLIPS.some(c => c.id === id));
  const { box, choose } = player(shown.map(([, id]) => [id, undefined, undefined, id === 'promotion' && promotion.standard]), still, () => { box.remove(); plain(); }), buttons: HTMLElement[] = [];
  const mark = (i: number) => buttons.forEach((b, n) => b.setAttribute('aria-pressed', String(n === i)));
  for (const line of rows) {
    const i = shown.indexOf(line); if (i < 0) { row(line[0], line[2]); continue; }
    const b = press(line[2], () => { mark(i); choose(i); if (getComputedStyle(box).position !== 'sticky') page.scrollTop = 0; });
    buttons.push(b); row(line[0], b);
  }
  const at = Math.max(0, shown.findIndex(([, id]) => id === first)); mark(at); page.prepend(box); if (at) choose(at); if (rest.children.length) { more.open = first === 'promotion'; page.append(more); } return page;
}
