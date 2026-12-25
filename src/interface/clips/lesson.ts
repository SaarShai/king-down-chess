/**
 * The lesson clip on a page of the Guide. The clip takes the place of the small board, and "Try it" brings that board back.
 * It plays three times and rests: a tap stops it or plays it again. Reduced motion has three stills, one for each tap.
 * Pixel only: its figures are the figures of that board. A page without a clip, or without its pictures, keeps the small board.
 */
import { CLIPS } from './clips';
import { compile, type Clip } from './script';
import { WIDTH, clipView, heightOf, picturesOf, stillsOf, type Art } from './draw';
import atlasUrl from '../../render/pixel/atlas.webp';
import './lesson.css';

type Part = readonly [id: string, name?: string, /** the sentence below this clip, if the page's own sentence says something else */ line?: string];
/** An entry of the Guide: `piece/A` Archer, `power/IceWall` Ice Wall, `card/Vault` Hop. */
export interface Entry { id: string; name: string }
/** Pages with two or three clips, each with a short name on its button. Any other page takes the clip with its own name, so a new clip needs no line here. */
const OWN: Record<string, readonly Part[]> = {
  'power/Mercy': [['shelter', 'Your pieces', 'Only pawns can capture your pieces next to your King.'], ['mercy', 'Your King']],
  'power/Darkness': [['darkness', 'Your pawns'], ['dusk', 'Their pawns', 'When they have Darkness, their pawns capture straight ahead, not diagonally.'],
    ['nightking', 'Your King', 'Your King can also move 2 squares in a line, over an empty square.']],
  'piece/M': [['maester', 'Any piece'], ['kingswap', 'Your King', 'Both on your first row: it swaps with your King from any distance.']],
};
const key = (s: string) => s.replace(/\W/g, '').toLowerCase();
/** The clips of a page. A power starts at its medal and a card at its card, so neither takes the clip of the other. */
export function clipsOf({ id, name }: Entry): readonly Part[] {
  if (OWN[id]) return OWN[id].filter(([part]) => CLIPS.some(c => c.id === part));
  const [section, own] = id.split('/'), names = [key(name), key(own)];
  const clip = CLIPS.find(c => (names.includes(key(c.id)) || names.includes(key(c.name))) && (section === 'piece' || c.mode === section + 's'));
  return clip ? [[clip.id]] : [];
}
/** The lines of "The match": a line opens its clip. The lines with a sign come first, and Paper has those alone; the others wait behind "More rules", where the clip of any new rule stands with its name. */
const LINES: readonly (readonly [icon: string, clip: string, line: string])[] = [
  ['king', 'check', 'Check: save your King. No way to save him is checkmate: the game is over.'],
  ['end', 'turn', 'Undo works until your turn ends.'],
  ['king', 'draw', 'No check, but no move, card or power is possible: a draw.'],
  ['three', 'repeat', 'Same board, same cards, same turn, three times: a draw.'],
  ['fire', 'firewall', 'Firewall: nobody can capture this piece. Checkmate still works.'],
  ['circle', 'shelter', 'Pale circle beside the King: nobody can capture this piece. With the pawn sign, only a pawn can.'],
  ['', 'cards', 'Both players have the same cards. Each works once.'],
  ['', 'free', 'A free card does not use your move.'],
  ['', 'rest', 'You cannot play a locked card now.'],
  ['', 'promotion', 'Last row: a Queen, Rook, Bishop or Knight.'],
  ['', 'crown', 'The beaten King can offer his crown. Accept it, and you win.'],
  ['', 'clock', 'Whole match clock: each turn that you end gives you seconds back.'],
];
/** The clips of rules: they belong to no piece, power or card. */
export function ruleClips(entries: readonly Entry[]): readonly Clip[] {
  const taken = new Set(entries.flatMap(e => clipsOf(e).map(([id]) => id)));
  return CLIPS.filter(c => !taken.has(c.id));
}
/** Twenty-five pictures a second: enough for drawn frames, and half the work of the screen's own rate. */
const STEP = 40, PASSES = 3;

const loaded = new Map<string, Promise<HTMLImageElement>>();
const load = (url: string) => {
  let image = loaded.get(url);
  if (!image) { const fresh = new Image(); fresh.src = url; loaded.set(url, image = fresh.decode().then(() => fresh)); image.catch(() => loaded.delete(url)); }
  return image;
};
/** The figures, and the paintings of cards and medals that the match has too. */
export async function artFor(names: readonly string[]): Promise<Art> {
  const [sheet, ...pictures] = await Promise.all([atlasUrl, ...names.map(name => `/ui/pixel-art/${name}.webp`)].map(load));
  return { sheet, picture: name => pictures[names.indexOf(name)] };
}

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const n = document.createElement(tag); n.className = cls; n.textContent = text; return n; };
const press = (label: string, fn: () => void, cls = '') => { const b = node('button', cls, label); b.type = 'button'; b.onclick = fn; return b; };

/** The player of one page: its box, and a way to choose a clip. `still` says if the reader wants no motion; `fail` runs when a picture does not load. */
function player(list: readonly Part[], still: () => boolean, fail: () => void, chosen = (_: Part) => {}): { box: HTMLElement; choose(i: number): void } {
  const open = ([id]: Part) => { const clip = CLIPS.find(c => c.id === id)!, script = compile(clip); return { clip, script, high: heightOf(script) }; };
  const box = node('section', 'clip'), stage = press('', tap, 'clip-stage'), canvas = node('canvas'), marks = node('span', 'clip-steps');
  const sheet = document.createElement('canvas'), pen = canvas.getContext('2d')!;
  let now = 0, part = open(list[0]), view: ReturnType<typeof clipView> | undefined, at = 0, last = 0, drawn = -1, step = 0, scale = 1, running = 0, rest = false, seen = false;
  marks.append(node('i'), node('i'), node('i')); marks.setAttribute('aria-hidden', 'true'); stage.append(canvas, marks);
  const choose = (i: number) => { now = i; part = open(list[i]); chosen(list[i]); start(); };
  if (list.length > 1 && list[0][1]) {
    const names = node('div', 'clip-names');
    names.append(...list.map(([, name], i) => press(name!, () => choose(i)))); box.append(names);
  }
  box.append(stage);

  function draw(t: number, posed = false): void {
    if (!view) return;
    view.renderAt(t, posed); pen.imageSmoothingEnabled = false; pen.drawImage(sheet, 0, 0, canvas.width, canvas.height);
  }
  /** One art pixel is a whole number of screen pixels. A narrow phone has no room for that: there the picture is drawn double and the browser makes it smaller. */
  function fit(): void {
    const page = stage.closest('.fg-folio'), dpr = devicePixelRatio || 1; if (!page || !stage.clientWidth) return;
    // The sentence and "Try it", or the first lines of "The match", stay in view below the clip. On a wide page they stand beside it.
    const below = matchMedia('(min-width: 46.01em)').matches ? 40 : page.matches('.clip-match') ? 200 : 132, spare = innerHeight - stage.getBoundingClientRect().top - (getComputedStyle(box).position === 'sticky' ? 0 : page.scrollTop) - below - (still() ? 28 : 0);
    const room = Math.min(stage.clientWidth + 6, Math.max(241, spare * WIDTH / part.high));
    const whole = Math.max(1, Math.floor(room * dpr / WIDTH)) / dpr, soft = whole < 1 && whole < .85 * Math.min(1, room / WIDTH), zoom = soft ? Math.min(1, room / WIDTH) : whole;
    canvas.style.width = `${WIDTH * zoom}px`; canvas.style.height = `${part.high * zoom}px`; stage.style.height = `${part.high * zoom + (still() ? 28 : 0)}px`;
    scale = soft ? 2 : 1; canvas.toggleAttribute('data-soft', soft);
    if (canvas.width !== WIDTH * scale || canvas.height !== part.high * scale) { canvas.width = WIDTH * scale; canvas.height = part.high * scale; show(); }
  }
  /** Draw the moment that the clip is at. */
  function show(): void { if (still()) draw(stillsOf(part.script)[step], true); else if (rest && at === 0) draw(stillsOf(part.script)[2], true); else draw(at); drawn = -1; }
  function say(): void {
    const calm = still(); marks.hidden = !calm; [...marks.children].forEach((m, i) => m.toggleAttribute('data-on', i === step)); stage.toggleAttribute('data-rest', rest && !calm);
    stage.setAttribute('aria-label', calm ? `${part.clip.name}, picture ${step + 1} of 3. Next picture` : `${rest ? 'Play' : 'Stop'} the ${part.clip.name} clip`);
    box.querySelectorAll('.clip-names button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === now)));
  }
  function tap(): void {
    if (still()) { step = (step + 1) % 3; show(); say(); return; }
    rest = !rest; say(); run();
  }
  /** Play the chosen clip from its first picture. */
  function start(): void {
    at = step = 0; rest = false; view = undefined; say(); fit();
    const mine = part; void artFor(picturesOf(mine.clip)).then(a => { if (part !== mine) return; view = clipView(sheet, mine.script, a); fit(); show(); run(); }, () => { if (box.isConnected) fail(); });
  }
  function run(): void { if (!running && seen && view && !rest && !still()) { last = performance.now(); running = requestAnimationFrame(tick); } }
  function tick(now: number): void {
    running = 0; if (!view || !seen || rest || !box.isConnected || still()) return;
    at += Math.min(100, now - last); last = now;
    if (at >= part.clip.ms * PASSES) { at = 0; rest = true; show(); say(); return; }
    const frame = Math.floor(at / STEP); if (frame !== drawn) { drawn = frame; draw(frame * STEP); }
    running = requestAnimationFrame(tick);
  }
  // Both observers end with the page: they hold nothing but the box.
  new IntersectionObserver(all => { seen = all.at(-1)!.isIntersecting; run(); }).observe(stage);
  new ResizeObserver(fit).observe(box);
  start(); return { box, choose };
}

/** Put the clip of an entry on its finished page. A page about the rival's side never says "your", so there a page with "Your pawns" and "Your King" keeps the small board. "Try it" shows the small board of the page, and "Watch demo" on that board shows the clip again. */
export function lesson(entry: Entry, page: HTMLElement, still: () => boolean, rival = false): void {
  const { id } = entry, clips = clipsOf(entry); if (!clips.length || rival && clips.length > 1) return;
  const body = page.querySelector<HTMLElement>('.fg-detail-body')!, copy = body.querySelector('.fg-copy')!, demo = body.querySelector<HTMLElement>('.fg-demo')!, notes = copy.querySelector('.fg-notes');
  let ready = true; // without its pictures the page keeps the small board, and "Watch demo" plays on that board
  const words = page.querySelector('.fg-headline')!.lastChild as Text, own = words.data; let said = clips[0][2] ?? own;
  const watch = (on: boolean) => { page.toggleAttribute('data-clip', on); words.data = on ? said : own; page.scrollTop = 0; };
  const go = press('Try it', () => { watch(false); demo.querySelector<HTMLElement>('.fg-board [tabindex="0"]')?.focus({ preventScroll: true }); }, 'clip-try');
  // The words of the page stand below the clip: the picture says it first.
  const line = page.querySelector('.fg-headline')!, cost = id.startsWith('power/') && page.querySelector('.fg-cost'); if (cost) line.prepend(cost, ' ');
  copy.append(line, ...copy.querySelectorAll('.fg-missing')); copy.after(go);
  if (id.startsWith('piece/')) page.prepend(copy.querySelector('.fg-identity')!);
  if (notes) { const rules = node('details', 'clip-rules'); rules.append(node('summary', '', 'Full rules'), notes); body.append(rules); reveal(rules, () => notes); }
  demo.addEventListener('click', event => {
    const play = (event.target as HTMLElement).closest('.fg-play'); if (!ready || !play || !/^(Watch demo|Replay)$/.test(play.textContent!)) return;
    event.stopImmediatePropagation(); watch(true); go.focus({ preventScroll: true });
  }, true);
  body.before(player(clips, still, () => { ready = false; watch(false); }, ([, , line]) => { words.data = said = line ?? own; }).box); watch(true);
}

/** The lines that open stand below the edge of the page: bring the first of them into view. */
const reveal = (rules: HTMLDetailsElement, first: () => Element | null | undefined) => rules.addEventListener('toggle', () => { if (rules.open) first()?.scrollIntoView({ block: 'nearest' }); });

/** What a player asks about a match: lines, and one clip that shows the line that the player taps. Paper has the lines alone. */
export function matchPage(entries: readonly Entry[], pixel: boolean, still: () => boolean): HTMLElement {
  const page = node('article', 'fg-folio clip-match'), list = node('ul', 'clip-lines'), others = ruleClips(entries).filter(c => !LINES.some(([, id]) => id === c.id));
  page.tabIndex = 0; page.setAttribute('aria-label', 'The match'); page.append(list);
  const more = node('details', 'clip-rules'), rest = node('ul', 'clip-lines'); more.append(node('summary', '', 'More rules'), rest); reveal(more, () => rest.children[2] ?? rest.lastElementChild);
  const row = (icon: string, inside: Node | string) => { const li = node('li'); li.dataset.icon = icon; li.append(inside); (icon ? list : rest).append(li); };
  const plain = () => { more.remove(); list.replaceChildren(); for (const [icon, , line] of LINES) if (icon) row(icon, line); };
  if (!pixel) { plain(); return page; }
  const rows = [...LINES, ...others.map(c => ['', c.id, c.name] as const)], shown = rows.filter(([, id]) => CLIPS.some(c => c.id === id));
  const { box, choose } = player(shown.map(([, id]) => [id]), still, () => { box.remove(); plain(); }), buttons: HTMLElement[] = [];
  const mark = (i: number) => buttons.forEach((b, n) => b.setAttribute('aria-pressed', String(n === i)));
  for (const line of rows) {
    const i = shown.indexOf(line); if (i < 0) { row(line[0], line[2]); continue; }
    const b = press(line[2], () => { mark(i); choose(i); if (getComputedStyle(box).position !== 'sticky') page.scrollTop = 0; });
    buttons.push(b); row(line[0], b);
  }
  mark(0); page.prepend(box); if (rest.children.length) page.append(more); return page;
}
