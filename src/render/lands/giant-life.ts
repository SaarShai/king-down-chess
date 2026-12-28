import { FrameSounds } from '../pixel/frame-sound';
import { onDrama } from '../../interface/play/drama';
import { still } from '../../interface/motion/play';
import { slowLink } from '../slow-link';
import { lightSide, mixPoses, turnOf } from './king-turn';
import { earthFrame, EARTH_ACROSS } from './earth-turn';
import { breathFrame, drawingAt, wakeFrame, filmsOf, readFilms, type Act, type Film } from './giant-films';

/** Trial words in the address: `&films=frost-lose` shows a film that waits for Saar, `&films=off` none at all. */
const asked = (globalThis.location ? new URLSearchParams(location.search).get('films') ?? '' : '').split(',');
/** Request the lift with the two stills. The board never waits for a decode. */
let earthSheet: HTMLImageElement | undefined;
export function readyEarth(): HTMLImageElement | undefined {
  if (still() || slowLink() || asked.includes('off')) return;
  if (!earthSheet) {
    earthSheet = new Image();
    earthSheet.onerror = () => { earthSheet = undefined; };
    earthSheet.src = '/ui/lands/kings/mud/turn.webp';
    void earthSheet.decode().catch(() => {}); // warm the sheet outside the first animation frame
  }
  return earthSheet;
}
/** The films of the King who sits opposite now. A rematch has them already. */
// Cache only complete packs. A cancelled request cannot affect the next match.
let known: { king: string; files: Map<string, Map<Act, Film>> } | undefined;
function bring(king: string, wanted: Map<Act, string>, signal: AbortSignal, ready: (films: Map<Act, Film>) => void) {
  if (known?.king !== king) known = { king, files: new Map() };
  const { files } = known;
  for (const file of new Set(wanted.values())) {
    const publish = (pack: Map<Act, Film>) => {
      if (signal.aborted) return;
      files.set(file, pack);
      ready(new Map([...pack].filter(([act]) => wanted.get(act) === file)));
    };
    const cached = files.get(file);
    if (cached) { publish(cached); continue; }
    void fetch(`/ui/lands/kings/${file}.pack`, { priority: wanted.has('win') || wanted.has('lose') ? 'high' : 'low', signal }).then(async answer => {
      if (answer.ok) publish(readFilms(await answer.arrayBuffer()));
    }).catch(() => {}); // Only this movement falls back to its still.
  }
}

/** A Pawn is no blow to a King. */
const strong = (piece: string | null): boolean => !!piece && piece !== 'pawn';

/** What the large King opposite does in one match. His still picture is always there; while he moves, this one canvas stands in its place. Nothing in the match waits for him. */
class Life {
  private readonly requests = new AbortController();
  private readonly films = new Map<Act, Film>();
  private readonly wanted: Map<Act, string>;
  private asked = false;
  /** The film that runs, and the picture in which he stands or to which it leads. */
  private act?: Act;
  private pose: 'rest' | 'guard' = 'rest';
  private readonly sounds: FrameSounds;
  private side?: ReturnType<typeof lightSide>;
  private breath?: { film: Film; picture: ImageBitmap };
  private useBreath = false;
  private earth?: HTMLImageElement;
  private drawing = 0;
  private beat?: ReturnType<typeof setInterval>;
  /** A newer film ends the older one. */
  private run = 0;
  private sheet?: { film: Film; picture: Promise<ImageBitmap> };
  private end?: { act?: Act; missed?: boolean; ready?: () => void; wait?: Promise<void> };
  private readonly watch = new MutationObserver(() => this.settle());
  constructor(private readonly game: HTMLElement, private readonly king: string, private readonly stills: (HTMLImageElement | HTMLCanvasElement)[], private readonly canvas: HTMLCanvasElement) {
    this.sounds = new FrameSounds(king);
    this.wanted = filmsOf(king, asked);
    this.watch.observe(game, { attributes: true, attributeFilter: ['data-tray', 'data-state', 'data-moment', 'data-live-reply', 'data-look-past'] });
    const seat = game.querySelector(':scope > .play-opp'); if (seat) this.watch.observe(seat, { subtree: true, attributes: true, attributeFilter: ['data-check'] });
    this.watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
    if (king === 'mud') readyEarth();
    this.settle();
  }
  private load(): void {
    if (this.asked || still() || slowLink() || asked.includes('off')) return; this.asked = true;
    // The board, its pieces and the first move come first.
    this.beat = setInterval(() => {
      if (!this.game.isConnected) { clearInterval(this.beat); return; }
      if (document.hidden || !this.canvas.offsetWidth || this.game.querySelector('.play-versus') || !this.game.querySelector('.play-grid:not([inert])')) return; // in a lesson and in the Daily he is not on the page
      clearInterval(this.beat);
      let decoding = false;
      const moves = new Map([...this.wanted].filter(([act]) => act !== 'win' && act !== 'lose'));
      this.sounds.warmKing('breath');
      bring(this.king, moves, this.requests.signal, films => {
        if (!this.canvas.isConnected) return;
        for (const [act, film] of films) { this.films.set(act, film); this.sounds.warmKing(act); }
        if (films.has('alarm') && this.guard) this.settle();
        const film = films.get('breath');
        if (!film || decoding) return;
        decoding = true;
        // Decode before the turn. A late film joins on the next change of side.
        void createImageBitmap(film.sheet).then(picture => {
          if (this.canvas.isConnected) this.breath = { film, picture }; else picture.close();
        }).catch(() => {}); // The two stills work without a pack.
      });
    }, 700);
  }
  private get over(): boolean { return this.game.dataset.state === 'result' || this.game.hasAttribute('data-moment'); }
  private get guard(): boolean {
    return this.side === 'own' && !!this.films?.has('alarm') && !!this.game.querySelector('.play-opp .play-seat-ring[data-check=true]');
  }

  /** The same clock lowers one King and wakes the other. A new turn cuts
   * short any reaction to the old move. No callback can restore the old light. */
  private settle(): void {
    if (this.over) {
      this.side = undefined;
      const { moment } = this.game.dataset;
      if (moment === 'win' || moment === 'loss') this.told(moment);
      else if (!this.end) this.rest();
      return;
    }
    if (this.end) { this.end = undefined; this.stay(false); }
    this.load();
    const side = lightSide(this.game.dataset);
    if (this.side !== side || still()) {
      this.sounds.stop();
      const wake = this.side === 'own' && side === 'rival' && !still() && !!this.canvas.offsetWidth;
      if (wake) this.sounds.king('breath');
      this.side = side;
      if (side === 'rival') {
        this.useBreath = !!this.breath && !still();
        if (this.king === 'mud') {
          const sheet = readyEarth();
          // A late sheet must never replace a different helmet halfway through a turn.
          this.earth = sheet?.complete && sheet.naturalWidth ? sheet : undefined;
        }
      }
      this.light(wake);
      return;
    }
    if (this.guard && this.pose !== 'guard') this.play('alarm', 'guard');
    else if (!this.guard && this.pose === 'guard') this.play('alarm', 'rest', true);
  }

  private light(wake = false): void {
    const run = ++this.run, turn = turnOf(this.game);
    this.act = undefined; this.pose = 'rest';
    const sheet = this.earth, rising = this.side === 'rival', from = this.drawing;
    if (this.king === 'mud' && (!sheet || still() || this.side === 'off')) {
      this.drawing = 0;
      this.show(false, rising);
      return;
    }
    const timed = this.useBreath && this.breath?.film.whole ? this.breath : undefined;
    const wakeMs = timed?.film.frames.slice(0, timed.film.end).reduce((sum, [, ms]) => sum + ms, 0) ?? 0;
    let drawn = -1;
    const frame = (now: number): void => {
      if (run !== this.run || !this.canvas.isConnected) return;
      const crossing = turn.at(now);
      if (sheet) {
        const cell = earthFrame(from, rising, crossing);
        if (cell !== drawn) {
          this.drawCell(sheet, EARTH_ACROSS, cell, [0, 0, 200, 210]);
          this.show(cell !== 0);
          this.drawing = drawn = cell;
        }
        if (crossing.duration && (rising || cell)) requestAnimationFrame(frame);
        return;
      }
      const { rival, moving } = crossing;
      const [rest, awake] = this.stills;
      // A whole breath has its own sound clock. Both ends match the rest
      // silhouette. A short turn returns by the nearer end before handover.
      if (timed && !still()) {
        const { film, picture } = timed, last = film.end - 1;
        if (!rising && !moving) { this.drawing = 0; this.show(false); return; }
        const end = from < last / 2 ? 0 : last;
        // A capture can finish after the wake. Resume the quiet breath
        // without repeating the rise or advancing through a whole loop.
        const index = rising ? wakeFrame(film, crossing.elapsed + (wake ? 0 : wakeMs), wakeMs)
          : from >= film.end ? from : Math.round(from + (end - from) * crossing.elapsed / crossing.duration);
        this.drawing = index;
        const cell = film.frames[index][0];
        if (cell !== drawn) {
          this.draw(film, picture, index);
          if (drawn < 0) this.show(true);
          drawn = cell;
        }
        if (rising ? film.loop || index < last : moving) requestAnimationFrame(frame);
        return;
      }
      if (this.useBreath && this.breath && rival > 0 && !still()) {
        const { film, picture } = this.breath;
        this.draw(film, picture, breathFrame(rival));
        this.show(true);
      } else if (moving && rest.width && awake.width) {
        // Both stills are already sampled on the film's grid.
        const pen = this.canvas.getContext('2d')!;
        pen.save(); pen.resetTransform();
        mixPoses(pen, rest, awake, rival);
        pen.restore();
        this.show(true);
      } else this.show(false, this.side === 'rival');
      if (moving) requestAnimationFrame(frame);
    };
    frame(performance.now());
  }
  /** A piece fell, or its fall was taken back. */
  answer(act: 'capture' | 'hurt'): void { if (this.films?.has(act) && !this.over && !still() && !this.guard && this.side === (act === 'hurt' ? 'own' : 'rival')) this.play(act, 'rest'); }
  quiet(): void { this.sounds.stop(); }
  rest(): void { this.quiet(); this.run++; this.drawing = 0; this.act = undefined; this.pose = 'rest'; this.show(false); }

  private play(act: Act, pose: Life['pose'], back = false, silent?: Film['frames']): void {
    const film = this.films!.get(act); if (!film) { this.rest(); return; }
    const cut = silent ? { ...film, frames: silent, end: silent.length } : film;
    // Early capture sheets include the change of side. The new films have their own start and end.
    const run = ++this.run, from = act === 'capture' && !film.whole ? 14 : back ? film.end : 0;
    const to = act === 'capture' && !film.whole ? 21 : back ? film.frames.length : cut.end;
    if (this.breath?.film.whole) this.drawing = 0;
    this.act = act; this.pose = pose;
    if (this.sheet?.film !== film) { void this.sheet?.picture.then(old => old.close(), () => {}); this.sheet = { film, picture: createImageBitmap(film.sheet) }; }
    void this.sheet.picture.then(picture => {
      let start = 0, drawn = -1;
      const frame = (now: number): void => {
        if (run !== this.run) return; if (!this.canvas.isConnected || still()) { this.rest(); return; }
        start ||= now; const i = drawingAt(cut, from, to, now - start), cell = i ?? to - 1;
        if (cell !== drawn) { this.draw(cut, picture, cell); if (drawn < 0) { this.show(true); if (!back && !silent) this.sounds.king(act); } drawn = cell; }
        if (i !== undefined) { requestAnimationFrame(frame); return; }
        this.act = undefined; if (this.end) { if (pose === 'guard') this.play('alarm', 'rest', true); return; } if (pose === 'rest') this.light(); this.settle();
      };
      requestAnimationFrame(frame);
    }, () => { if (run === this.run) { this.sheet = undefined; this.light(); } });
  }
  private draw(film: Film, picture: ImageBitmap, index: number): void {
    this.drawCell(picture, film.across, film.frames[index][0], film.cell);
  }
  private drawCell(picture: CanvasImageSource, across: number, cell: number, [x, y, w, h]: Film['cell']): void {
    const pen = this.canvas.getContext('2d')!;
    pen.clearRect(0, 0, 201, 211);
    pen.drawImage(picture, cell % across * w, Math.floor(cell / across) * h, w, h, x, y, w, h);
  }
  private show(on: boolean, awake = false): void {
    this.canvas.style.opacity = on ? '1' : '0';
    this.stills[0].style.opacity = on || awake ? '0' : '1';
    this.stills[1].style.opacity = on || !awake ? '0' : '1';
  }

  /** The match has ended: he may show what that means to him. */
  told(result: 'win' | 'loss' | 'draw'): void {
    if (this.end) return;
    const act = result === 'win' ? 'lose' : result === 'loss' ? 'win' : undefined;
    const end: Life['end'] = this.end = { act }, file = act && this.wanted.get(act);
    if (!act || !file || still() || slowLink() || asked.includes('off')) { this.rest(); return; }
    this.sounds.warmKing(act);
    this.stay(true); if (this.side === 'rival' || this.pose === 'rest') this.rest(); else if (!this.act && this.pose === 'guard') this.play('alarm', 'rest', true); // his last film begins at rest
    // Only the actual result needs an ending. The deadline for a late film belongs to the banner.
    bring(this.king, new Map([[act, file]]), this.requests.signal, films => {
      const film = films.get(act);
      if (this.end !== end || !film || end.missed) return;
      this.films.set(act, film);
      if (end.ready) { end.ready(); return; }
      // He closes his grip during the close-up. The banner and the win sound keep their clocks.
      if (film.gather && !this.act && !end.wait && !still()) this.play(act, 'rest', false, film.gather);
    });
    setTimeout(() => { if (this.end === end && !end.wait) this.stay(false); }, 5000); // no banner asked for him
  }
  /** At the end the result takes his place, unless he has something to show. */
  private stay(on: boolean): void { for (const picture of [this.stills[0], this.canvas]) picture.toggleAttribute('data-last', on); }
  /** His last film, after the close picture of the beaten King and before the banner. The banner waits for this answer, and any press gives it at once: the ways on are there already. Nothing when he has no such film. */
  last(): Promise<void> | undefined {
    const end = this.end, film = end?.act && this.films?.get(end.act);
    // On timeout and resignation there is no close-up to hide the fetch.
    // The controls already work. Skip on the first press or a late response.
    if (end?.act && !film && !end.missed && !this.game.dataset.moment && this.wanted.has(end.act)
      && !still() && !document.hidden && !slowLink() && !asked.includes('off')) {
      return new Promise<void>(resolve => {
        const skip = () => { end.missed = true; finish(); };
        const finish = () => {
          clearTimeout(timer);
          this.requests.signal.removeEventListener('abort', skip);
          for (const key of ['pointerdown', 'keydown']) removeEventListener(key, skip, true);
          end.ready = undefined;
          if (this.end === end && !end.missed) resolve(this.last());
          else { this.stay(false); resolve(); }
        };
        const timer = setTimeout(skip, 220);
        end.ready = finish;
        this.requests.signal.addEventListener('abort', skip, { once: true });
        for (const key of ['pointerdown', 'keydown']) addEventListener(key, skip, true);
      });
    }
    if (!end || !film || still() || document.hidden) {
      if (end) end.missed = true;
      this.stay(false);
      return undefined;
    }
    return end.wait ??= new Promise<void>(done => {
      const hold = film.frames.at(-1)![1], free = (press?: Event) => {
        clearTimeout(timer);
        for (const key of ['pointerdown', 'keydown']) removeEventListener(key, free, true);
        if (!press && film.gather && this.end === end && !still()) this.play(end.act!, 'rest', false, [...film.gather].reverse());
        setTimeout(() => { if (this.end === end) this.rest(); this.stay(false); }, 250);
        done();
      };
      const timer = setTimeout(free, film.frames.reduce((sum, [, ms]) => sum + ms, 0) - (hold > 200 ? hold : 0));
      for (const press of ['pointerdown', 'keydown']) addEventListener(press, free, true);
      this.stay(true); this.play(end.act!, 'rest');
    });
  }
  leave(): void { this.quiet(); this.requests.abort(); this.run++; clearInterval(this.beat); this.watch.disconnect(); this.breath?.picture.close(); void this.sheet?.picture.then(picture => picture.close(), () => {}); }
}

let now: { game: HTMLElement; life: Life } | undefined;
/** He begins to live as soon as his films are there. */
export function live(game: HTMLElement, king: string, stills: (HTMLImageElement | HTMLCanvasElement)[], canvas: HTMLCanvasElement): void { now?.life.leave(); now = { game, life: new Life(game, king, stills, canvas) }; }
export function stopLife(game: HTMLElement): void { if (now?.game === game) { now.life.leave(); now = undefined; } }
/** What the banner of the end waits for, or nothing. */
export const lastFilm = (game: HTMLElement): Promise<void> | undefined => now?.game === game ? now.life.last() : undefined;

onDrama('contact', ({ by, yours, captured }) => { if (captured.side !== by && strong(captured.piece)) now?.life.answer(yours ? 'hurt' : 'capture'); });
onDrama('undo', ({ captured }) => { if (captured.length) now?.life.rest(); else now?.life.quiet(); });
onDrama('matchEnd', ({ result }) => now?.life.told(result));
