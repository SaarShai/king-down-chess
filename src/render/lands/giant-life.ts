import { onDrama } from '../../interface/play/drama';
import { still } from '../../interface/motion/play';
import { slowLink } from '../slow-link';
import { lightSide, mixPoses, turnOf } from './king-turn';
import { breathFrame, drawingAt, filmsOf, readFilms, type Act, type Film } from './giant-films';

/** Trial words in the address: `&films=frost-lose` shows a film that waits for Saar, `&films=off` none at all. */
const asked = (globalThis.location ? new URLSearchParams(location.search).get('films') ?? '' : '').split(',');
/** The films of the King who sits opposite now. A rematch has them already. */
type Pack = Promise<Map<Act, Film>>;
let known: { king: string; files: Map<string, Pack> } | undefined;
async function bring(king: string): Pack {
  if (known?.king !== king) known = { king, files: new Map() };
  const { files } = known, wanted = filmsOf(king, asked), out = new Map<Act, Film>();
  for (const file of new Set(wanted.values())) {
    let pack = files.get(file);
    if (!pack) {
      pack = fetch(`/ui/lands/kings/${file}.pack`, { priority: 'low' }).then(async answer => {
        if (!answer.ok) throw new Error('Missing film');
        return readFilms(await answer.arrayBuffer());
      });
      files.set(file, pack);
    }
    try { for (const [act, film] of await pack) if (wanted.get(act) === file) out.set(act, film); }
    catch { files.delete(file); } // One lost ending should not cost him his other movements.
  }
  return out;
}
/** A Pawn is no blow to a King. */
const strong = (piece: string | null): boolean => !!piece && piece !== 'pawn';

/** What the large King opposite does in one match. His still picture is always there; while he moves, this one canvas stands in its place. Nothing in the match waits for him. */
class Life {
  private films?: Map<Act, Film>;
  private asked = false;
  /** The film that runs, and the picture in which he stands or to which it leads. */
  private act?: Act;
  private pose: 'rest' | 'guard' = 'rest';
  private side?: ReturnType<typeof lightSide>;
  private breath?: { film: Film; picture: ImageBitmap };
  private useBreath = false;
  private beat?: ReturnType<typeof setInterval>;
  /** A newer film ends the older one. */
  private run = 0;
  private sheet?: { film: Film; picture: Promise<ImageBitmap> };
  private end?: { act?: Act; free?: () => void; wait?: Promise<void> };
  private readonly watch = new MutationObserver(() => this.settle());
  constructor(private readonly game: HTMLElement, private readonly king: string, private readonly stills: HTMLImageElement[], private readonly canvas: HTMLCanvasElement) {
    this.watch.observe(game, { attributes: true, attributeFilter: ['data-tray', 'data-state', 'data-moment', 'data-live-reply', 'data-look-past'] });
    const seat = game.querySelector(':scope > .play-opp'); if (seat) this.watch.observe(seat, { subtree: true, attributes: true, attributeFilter: ['data-check'] });
    this.watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
    this.settle();
  }
  private load(): void {
    if (this.asked || still() || slowLink() || asked.includes('off')) return; this.asked = true;
    // The board, its pieces and the first move come first.
    this.beat = setInterval(() => {
      if (!this.game.isConnected) { clearInterval(this.beat); return; }
      if (document.hidden || !this.canvas.offsetWidth || this.game.querySelector('.play-versus') || !this.game.querySelector('.play-grid:not([inert])')) return; // in a lesson and in the Daily he is not on the page
      clearInterval(this.beat);
      void bring(this.king).then(async films => {
        if (!this.canvas.isConnected) return;
        this.films = films;
        const film = films.get('breath'); if (!film) return;
        // Decode before the turn. A late film joins on the next change of side.
        const picture = await createImageBitmap(film.sheet);
        if (this.canvas.isConnected) this.breath = { film, picture }; else picture.close();
      }).catch(() => {}); // the two stills work without a pack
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
      this.side = side;
      if (side === 'rival') this.useBreath = !!this.breath && !still();
      this.light();
      return;
    }
    if (this.guard && this.pose !== 'guard') this.play('alarm', 'guard');
    else if (!this.guard && this.pose === 'guard') this.play('alarm', 'rest', true);
  }

  private light(): void {
    const run = ++this.run, turn = turnOf(this.game);
    this.act = undefined; this.pose = 'rest';
    const frame = (now: number): void => {
      if (run !== this.run || !this.canvas.isConnected) return;
      const { rival, moving } = turn.at(now);
      const [rest, awake] = this.stills;
      if (this.useBreath && this.breath && rival > 0 && !still()) {
        const { film, picture } = this.breath;
        this.draw(film, picture, breathFrame(rival));
        this.show(true);
      } else if (moving && rest.naturalWidth && awake.naturalWidth) {
        mixPoses(this.canvas.getContext('2d')!, rest, awake, rival);
        this.show(true);
      } else this.show(false, this.side === 'rival');
      if (moving) requestAnimationFrame(frame);
    };
    frame(performance.now());
  }
  /** A piece fell, or its fall was taken back. */
  answer(act: 'capture' | 'hurt'): void { if (this.films?.has(act) && !this.over && !still() && !this.guard && this.side === (act === 'hurt' ? 'own' : 'rival')) this.play(act, 'rest'); }
  rest(): void { this.run++; this.act = undefined; this.pose = 'rest'; this.show(false); }

  private play(act: Act, pose: Life['pose'], back = false): void {
    const film = this.films!.get(act); if (!film) { this.rest(); return; }
    // His capture starts and ends in darkness. Only its lit gestures belong in his turn.
    const run = ++this.run, from = act === 'capture' ? 14 : back ? film.end : 0;
    const to = act === 'capture' ? 21 : back ? film.frames.length : film.end;
    this.act = act; this.pose = pose;
    if (this.sheet?.film !== film) { void this.sheet?.picture.then(old => old.close(), () => {}); this.sheet = { film, picture: createImageBitmap(film.sheet) }; }
    void this.sheet.picture.then(picture => {
      let start = 0, drawn = -1;
      const frame = (now: number): void => {
        if (run !== this.run) return; if (!this.canvas.isConnected || still()) { this.rest(); return; }
        start ||= now; const i = drawingAt(film, from, to, now - start), cell = i ?? to - 1;
        if (cell !== drawn) { this.draw(film, picture, cell); if (drawn < 0) this.show(true); drawn = cell; }
        if (i !== undefined) { requestAnimationFrame(frame); return; }
        this.act = undefined; if (this.end) { if (pose === 'guard') this.play('alarm', 'rest', true); return; } if (pose === 'rest') this.light(); this.settle();
      };
      requestAnimationFrame(frame);
    }, () => { if (run === this.run) { this.sheet = undefined; this.light(); } });
  }
  private draw(film: Film, picture: ImageBitmap, index: number): void {
    const pen = this.canvas.getContext('2d')!, [x, y, w, h] = film.cell, [cell] = film.frames[index];
    pen.clearRect(0, 0, 200, 210);
    pen.drawImage(picture, cell % film.across * w, Math.floor(cell / film.across) * h, w, h, x, y, w, h);
  }
  private show(on: boolean, awake = false): void {
    this.canvas.style.opacity = on ? '1' : '0';
    this.stills[0].style.opacity = on || awake ? '0' : '1';
    this.stills[1].style.opacity = on || !awake ? '0' : '1';
  }

  /** The match has ended: he may show what that means to him. */
  told(result: 'win' | 'loss' | 'draw'): void {
    if (this.end) return;
    const act = result === 'win' ? 'lose' : result === 'loss' ? 'win' : undefined, end: Life['end'] = this.end = { act }, stays = act && this.films?.has(act) && !still();
    if (!stays) { this.rest(); return; }
    this.stay(true); if (this.side === 'rival' || this.pose === 'rest') this.rest(); else if (!this.act && this.pose === 'guard') this.play('alarm', 'rest', true); // his last film begins at rest
    setTimeout(() => { if (this.end === end && !end.wait) this.stay(false); }, 5000); // no banner asked for him
  }
  /** At the end the result takes his place, unless he has something to show. */
  private stay(on: boolean): void { for (const picture of [this.stills[0], this.canvas]) picture.toggleAttribute('data-last', on); }
  /** His last film, after the close picture of the beaten King and before the banner. The banner waits for this answer, and any press gives it at once: the ways on are there already. Nothing when he has no such film. */
  last(): Promise<void> | undefined {
    const end = this.end, film = end?.act && this.films?.get(end.act); if (!end || !film || still() || document.hidden) { this.stay(false); return undefined; }
    return end.wait ??= new Promise<void>(done => {
      const hold = film.frames.at(-1)![1], free = () => { clearTimeout(timer); for (const press of ['pointerdown', 'keydown']) removeEventListener(press, free, true); setTimeout(() => { if (this.end === end) this.rest(); this.stay(false); }, 250); done(); };
      const timer = setTimeout(free, film.frames.reduce((sum, [, ms]) => sum + ms, 0) - (hold > 200 ? hold : 0));
      for (const press of ['pointerdown', 'keydown']) addEventListener(press, free, true);
      this.stay(true); this.play(end.act!, 'rest');
    });
  }
  leave(): void { this.run++; clearInterval(this.beat); this.watch.disconnect(); this.breath?.picture.close(); void this.sheet?.picture.then(picture => picture.close(), () => {}); }
}

let now: { game: HTMLElement; life: Life } | undefined;
/** He begins to live as soon as his films are there. */
export function live(game: HTMLElement, king: string, stills: HTMLImageElement[], canvas: HTMLCanvasElement): void { now?.life.leave(); now = { game, life: new Life(game, king, stills, canvas) }; }
export function stopLife(game: HTMLElement): void { if (now?.game === game) { now.life.leave(); now = undefined; } }
/** What the banner of the end waits for, or nothing. */
export const lastFilm = (game: HTMLElement): Promise<void> | undefined => now?.game === game ? now.life.last() : undefined;

onDrama('contact', ({ by, yours, captured }) => { if (captured.side !== by && strong(captured.piece)) now?.life.answer(yours ? 'hurt' : 'capture'); });
onDrama('undo', ({ captured }) => { if (captured.length) now?.life.rest(); });
onDrama('matchEnd', ({ result }) => now?.life.told(result));
