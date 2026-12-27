import { fitNow } from '../hall/asked';
import './shelf.css';
import { edge } from '../../../render/lands/light';
import { reducedMotion } from '../fx';
import { isReady, ready, write } from '../page/letters';
import { clipWords } from '../texts';
import { cross, GOLD, NIGHT, rules } from './parts';
import { canSend, type Box, type Clip, type Cut, dailyCut, cutOf, develop, FPS, Reel, send } from './reel';

/** THE CLIP OF A MATCH: its last two turns on its own board, as Saar approved it on 26 December (second-hand/share-clip: win, loss, daily). No sentence stands over it; only a mate that the player gave says Checkmate.
 * The page is the match itself. The light goes out around the square that the clip shows, the turns play there once, and the device makes the file while they play. Then they play again and again until the player shares the file or leaves.
 * A Daily holds the whole unsolved board, without moves or captions.
 * All places are dots of the 718 x 937 screen, or of the 585 x 1266 dots of the phone; one dot of the clip is one dot of the board. */
export interface ClipHost {
  game: HTMLElement; /** The squares of the last two turns, and those of the last one, on the screen. */ squares: readonly Box[]; last: readonly Box[]; /** The lower edge of the board. */ floor: number;
  /** The board before the two turns. */ begin(): void;
  /** Each action of the two turns, played to its end. `here`: false when the film has started again, and the board belongs to the new one. */ steps: readonly ((here: () => boolean) => Promise<unknown>)[];
  /** The King goes down on his square. The camera stays where it is. */ fall?(): void; /** The squares with a piece at the end, or at any time in the clip. */ taken(ever: boolean): readonly Box[];
  won: boolean; mate: boolean; /** The board is at its start again after the last step, so the film goes round with a short rest. */ round?: boolean; /** The screen is a phone of 390 x 844. */ phone?: boolean; name: string;
  close(): void; /** No clip can be made here. */ failed(): void;
}
const node = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, words = '') => { const made = document.createElement(tag); made.className = css; if (words) made.textContent = words; return made; };
const canvasOf = (wide: number, tall = wide) => { const made = document.createElement('canvas'); made.width = wide; made.height = tall; return made; };
/** The board rests before the first turn, between two turns, after the last one and on the last picture. */
const BEAT = { first: 800, turn: 640, last: 420, fall: 1100, end: 2200, round: 2200 } as const, EMBER = ['#c8a878', '#9a7746'] as const;

const WINDOW = { wide: 718, tall: 937, dots: 1, x: 359, y: 889, cross: [680, 36] } as const, PHONE = { wide: 585, tall: 1266, dots: 1.5, x: 292, y: 1162, cross: [543, 112] } as const;

export function clipPage(host: ClipHost) {
  const { game } = host, page = node('dialog', 'shelf-clip'), canvas = node('canvas', 'shelf-clip-art'), title = node('h3', 'shelf-clip-title', host.round ? clipWords.daily : clipWords.title), told = node('p', 'shelf-clip-told'), share = node('button', 'shelf-clip-share', clipWords.share), shut = node('button', 'shelf-clip-shut');
  const { wide, tall, dots: exact, x: middle, y: line, cross: way } = host.phone ? PHONE : WINDOW;
  const fit = fitNow(), dots = fit ? 1 / fit.k : exact, x = fit?.x ?? 0, y = fit?.y ?? 0;
  const onScreen = ({ left, right, top, bottom }: Box): Box => ({ left: left * dots - x, right: right * dots - x, top: top * dots - y, bottom: bottom * dots - y }); page.toggleAttribute('data-phone', !!host.phone);
  canvas.width = wide; canvas.height = tall; canvas.ariaHidden = 'true'; title.id = 'shelf-clip-title'; title.tabIndex = -1; told.role = 'status'; page.setAttribute('aria-labelledby', title.id); share.type = shut.type = 'button'; share.ariaDisabled = 'true'; shut.setAttribute('aria-label', clipWords.close);
  page.append(canvas, title, told, share, shut);
  const pen = canvas.getContext('2d')!, cut: Cut = host.round ? dailyCut(host.squares.map(onScreen), host.floor * dots - y, wide) : cutOf(host.squares.map(onScreen), host.last.map(onScreen), host.floor * dots - y, wide), small = canvasOf(cut.side), eye = small.getContext('2d', { willReadFrequently: true })!, board = canvasOf(wide, tall), stone = board.getContext('2d')!; pen.imageSmoothingEnabled = eye.imageSmoothingEnabled = stone.imageSmoothingEnabled = false;
  const letters = new Image(); letters.src = '/ui/lands/shelf/clip.webp';
  /** The name of the game stands in the first corner where it covers no figure: below on the right, as in the approved films, or in another one. When a figure visits every corner, the end of the clip decides. */
  const low = cut.side - 18, free = (ever: boolean) => ([[cut.side - 70, low], [4, low], [cut.side - 70, 5], [4, 5]] as const).find(([x, y]) => !host.taken(ever).map(onScreen).some(({ left, right, top, bottom }) => { const at = (left + right) / 2 - cut.x; return Math.abs(at - x - 33) < 58 && bottom - cut.y > y - 1 && top - 22 - cut.y < y + 14; })), sign = free(true) ?? free(false) ?? [cut.side - 70, low];
  /** About how long the film will be. Its share grows on the two lines beside the word. */
  const whole = BEAT.first + host.steps.length * (900 + BEAT.turn) + (host.fall ? BEAT.fall : 0) + (host.round ? BEAT.round : BEAT.end);
  const left = new AbortController(), before = edge.cool; let reel = new Reel(cut.side), clip: Clip | undefined, run = 0, filming = false, gone = false, word = 0, dusk = 0, pressed = '', timer = 0, since = 0;
  /** The board draws in its own time; its canvas can be read only then. */
  const seen = (from: HTMLCanvasElement) => { const at = from.getBoundingClientRect(); stone.clearRect(0, 0, wide, tall); stone.drawImage(from, at.x * dots - x, at.y * dots - y, at.width * dots, at.height * dots); };
  function scene(): void {
    const land = game.querySelector<HTMLCanvasElement>('.kd-land'), { x, y, side } = cut; eye.fillStyle = NIGHT; eye.fillRect(0, 0, side, side);
    if (land) eye.drawImage(land, -x, -y, wide, tall); if (dusk) { eye.fillStyle = `rgba(9, 13, 30, ${.5 * dusk})`; eye.fillRect(0, 0, side, side); } eye.drawImage(board, -x, -y);
    if (letters.complete) { if (word) eye.drawImage(letters, 0, 0, 193, 30, side - 193 >> 1, 34 - Math.round((1 - word) * 8), 193, 30); eye.drawImage(letters, 0, 30, 66, 13, ...sign, 66, 13); }
  }
  /** The match without its scroll, its seats and its sword, in the dark: only the square has light. */
  function ground(): void {
    const land = game.querySelector<HTMLCanvasElement>('.kd-land'); pen.fillStyle = NIGHT; pen.fillRect(0, 0, wide, tall); if (land) pen.drawImage(land, 0, 0, wide, tall); pen.drawImage(board, 0, 0); pen.fillStyle = 'rgba(7, 9, 22, .8)'; pen.fillRect(0, 0, wide, tall);
    if (!isReady()) return; const down = (name: string) => pressed === name ? 2 : 0, text = share.textContent!;
    cross(pen, way[0], way[1] + down('shut'));
    write(pen, text, { size: 36, x: middle, y: line + down('share'), tone: clip ? GOLD : EMBER, edge: NIGHT }); rules(pen, text, middle, line, 36, clip ? 1 : filming ? Math.min(.97, (performance.now() - since) / whole) : 0);
  }
  const draw = () => { if (gone) return; ground(); pen.drawImage(small, cut.x, cut.y); };
  const beat = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
  /** Twenty-five pictures a second. When the device was late, the last picture stood longer: so the film keeps the time of the board. */
  function roll(own: number): void {
    if (own !== run || gone || !filming) return; const due = Math.floor((performance.now() - since) * FPS / 1000) + 1;
    if (due > reel.pictures.length) { scene(); const inks = new Uint32Array(eye.getImageData(0, 0, cut.side, cut.side).data.buffer); while (reel.pictures.length < due) reel.add(inks); draw(); } requestAnimationFrame(() => roll(own));
  }
  async function shoot(): Promise<void> {
    const own = ++run, here = () => own === run && !gone; stop.abort(); stop = new AbortController(); reel = new Reel(cut.side); clip = undefined; word = dusk = 0; clearTimeout(timer);
    edge.cool = () => host.won ? 0 : dusk; host.begin(); edge.ask?.(); await beat(160); if (!here()) return;
    filming = true; since = performance.now(); let over = false; const made = develop(reel, () => over, stop.signal), rest = async (ms: number) => { await beat(ms); return here(); }; roll(own);
    if (!await rest(BEAT.first)) return; for (const [i, step] of host.steps.entries()) { await step(here); if (!here() || !await rest(i + 1 < host.steps.length ? BEAT.turn : BEAT.last)) return; }
    if (host.fall) { host.fall(); if (!await rest(BEAT.fall)) return; }
    // After a loss the light goes out in eight steps, as on the page of the end; after a mate the word comes down on the board.
    if (!host.round) for (let k = 1; k <= 8; k++) { if (!host.won) { dusk = k / 8; edge.ask?.(); } else if (host.mate) word = Math.min(1, k / 4); if (!await rest(host.won ? 40 : 80)) return; }
    if (!await rest(host.round ? BEAT.round : BEAT.end)) return; filming = false; over = true; const done = await made; if (!here()) return; if (!done) { host.failed(); return; }
    clip = done; share.removeAttribute('aria-disabled'); share.textContent = wordOf(done); told.textContent = clipWords.ready; draw(); if (!reducedMotion()) again(own, 0);
  }
  const wordOf = (made: Clip) => canSend(made, host.name) ? clipWords.share : clipWords.save; share.textContent = wordOf({ file: new Blob(['0'], { type: 'video/mp4' }), kind: 'mp4' });
  let stop = new AbortController();
  /** The finished film, over and over. */
  function again(own: number, at: number): void {
    if (own !== run || gone || filming) return; const image = eye.createImageData(cut.side, cut.side), start = performance.now() - at * 1000 / FPS, all = reel.pictures.length; let shown = -1;
    const step = () => { if (own !== run || gone || filming) return; const now = Math.floor((performance.now() - start) * FPS / 1000) % all; if (now !== shown) { shown = now; reel.lay(now, new Uint32Array(image.data.buffer)); eye.putImageData(image, 0, 0); pen.drawImage(small, cut.x, cut.y); } requestAnimationFrame(step); }; step();
  }
  const hold = (part: HTMLButtonElement, name: string, act: () => void) => { part.addEventListener('pointerdown', () => { if (part.ariaDisabled !== 'true') { pressed = name; draw(); } }); for (const end of ['pointerup', 'pointercancel', 'pointerleave'] as const) part.addEventListener(end, () => { if (pressed) { pressed = ''; draw(); } }); part.addEventListener('click', () => { if (part.ariaDisabled !== 'true') act(); }); };
  hold(shut, 'shut', host.close);
  hold(share, 'share', () => { const own = clip; if (!own) return; void send(own, host.name).then(end => { if (gone || end !== 'saved') return; const word = share.textContent; share.textContent = told.textContent = clipWords.saved; draw(); setTimeout(() => { if (!gone && share.textContent === clipWords.saved) { share.textContent = word; draw(); } }, 1800); }); });
  // A page that nobody sees gives no pictures: the film starts again when it is there.
  document.addEventListener('visibilitychange', () => { if (gone) return; if (document.hidden) { if (filming) { run++; filming = false; } } else if (!clip) void shoot().catch(() => { if (!gone) host.failed(); }); }, { signal: left.signal });
  return {
    page,
    open(): void { edge.seen = seen; edge.ask?.(); void ready().catch(() => {}).then(() => shoot()).catch(() => { if (!gone) host.failed(); }); },
    close(): void { gone = true; run++; left.abort(); stop.abort(); clearTimeout(timer); if (edge.seen === seen) edge.seen = undefined; edge.cool = before; edge.ask?.(); },
  };
}
