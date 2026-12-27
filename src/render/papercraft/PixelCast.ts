import * as THREE from 'three';
import { G, LETTERS, NAMES, P, PROMOTIONS, colorOf, typeOf } from '../../rules/engine';
import { isLineup } from '../../rules/rules';
import { CastPlayer } from '../pixel/cast/clips';
import { blocksOf, castNames, filmNames, loadCast, riseNames, type Blocks, type CastArt } from '../pixel/cast/load';
import { meets } from '../pixel/cast/switch';
import { onSpeech } from '../sfx';
import { PixelMeet, type MeetFigure } from './PixelMeet';
export { paintEarly } from '../pixel/cast/load';

/** The pictures of one living character on the graphics chip: one byte for each pixel, and its colours in both armies. */
export interface CastTextures { art: CastArt; numbers: THREE.DataTexture; colours: THREE.DataTexture; fx: ReadonlySet<string>; /** a cell as blocks for the ink of the effects */ blocks(cell: number, army: 'white' | 'black'): Blocks }
/** What the living cast needs from a figure on the stone board. */
export interface CastFigure extends MeetFigure {
  readonly castName: string;
  /** He stands on a square, free to move a little: not frozen, not down, not on his way. */
  readonly free: boolean;
  join(art: CastTextures, player: CastPlayer): void;
  /** The pictures for a meeting came. */
  learn(art: CastTextures): void;
}
export interface CastHost {
  figures: ReadonlySet<CastFigure>;
  upload(texture: THREE.Texture): void;
  /** The board shows movement and no move plays. */
  active(): boolean;
  /** The board shows no movement at all: less motion, or motion off. Then no sheet is asked for. */
  still(): boolean;
  phone(): boolean;
  /** Less than ten seconds are left on a clock that runs. */
  hurried?(): boolean;
  /** `Rules.promotionSet`: what a Pawn can become in this match, also when no such piece stands on the board any more. */
  promotes?(): string;
  /** Every frame, while it returns true. */
  tick(run: (dt: number) => boolean): () => void;
  /** Draw the figures again. The ground stays as it is. */
  breathe(): void;
}

/** One beat of a calm figure. The drawings of a loop change 12 times a second; 6 are enough at rest. */
const BEAT_MS = 160;
/** Between two figures that move, the board is still. */
const PAUSE_MS = 2800;
/** Without a touch for this long, nobody moves any more. */
const AWAY_MS = 60_000;

/** A quiet moment (the clip `idle`): the first one after so many still ms, the next ones 12 to 20 seconds after the last one. */
const QUIET_MS = 8000, NEXT_QUIET_MS = [15_000, 12_000, 18_000, 13_500, 20_000, 16_500], LOOK_MS = 500;
/** Who has the next one: another kind of figure than the last ones, and never the one who had it just now. The same for the same match. */
export function nextQuiet<T extends { readonly castName: string }>(free: readonly T[], done: readonly T[]): T | undefined {
  const others = free.filter(f => f !== done.at(-1)), last = (f: T) => done.map(d => d.castName).lastIndexOf(f.castName), least = Math.min(...others.map(last)), own = others.filter(f => last(f) === least);
  return own[done.length * 5 % own.length];
}

/** Device memory is known only in Chromium. Safari says 4 processors on every iPhone, so the processors alone say nothing. */
export function slowDevice(of: { deviceMemory?: number; hardwareConcurrency?: number } = navigator as never): boolean {
  return of.deviceMemory !== undefined && (of.deviceMemory <= 3 || (of.hardwareConcurrency ?? 8) <= 4);
}
/** Who moves next: another part of the board each time, everyone in his turn, the same for the same turn. */
export function nextIdlers<T>(free: readonly T[], turn: number, most: number): T[] {
  const n = free.length, common = (a: number, b: number): number => b ? common(b, a % b) : a;
  // Steps that share no divisor with the number of figures reach every one of them.
  let step = Math.max(1, Math.round(n * .38)); while (common(step, n) > 1) step++;
  return Array.from({ length: Math.min(n, most) }, (_, i) => free[(turn * most + i) * step % n]);
}

/** The figures that a Pawn can become in a match with a lineup. */
export const lineupNames = (set: string): readonly string[] => isLineup(set) ? [...new Set(set.split(':').slice(1).join('').replace(/[KP]/g, ''))].map(letter => NAMES[LETTERS.indexOf(letter)]) : [];

/** The living figures on the stone board: their sheets, and the calm between two moves. */
export class PixelCast {
  private readonly arts = new Map<string, CastTextures>();
  private readonly asked = new Set<string>();
  /** Sheets that came in the middle of a move. */
  private readonly late = new Map<string, CastArt>();
  private readonly names = new Set(castNames());
  /** How two of them meet. */
  readonly meet?: PixelMeet;
  readonly half = slowDevice();
  private timer = 0;
  private turn = 0;
  private quiet = 0;
  private gone = false;
  /** How long the board is still, how long ago the last quiet moment ended, who had one, and until when somebody speaks. */
  private calm = 0; private since = Infinity; private readonly mused: CastFigure[] = []; private speaks = 0; private down = false;
  private readonly heard = onSpeech(seconds => { this.speaks = performance.now() + seconds * 1000; });
  private readonly moved = () => { this.calm = 0; };
  private readonly lifted = () => { this.down = false; this.calm = 0; };
  private readonly touched = (e?: Event) => { if (e?.type === 'pointerdown') this.down = true; this.hush(); this.quiet = 0; if (!this.timer && !document.hidden) this.plan(PAUSE_MS); };

  constructor(private readonly host: CastHost) {
    for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, this.touched, { passive: true });
    window.addEventListener('pointermove', this.moved, { passive: true }); for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, this.lifted, { passive: true });
    document.addEventListener('visibilitychange', this.touched);
    if (meets) this.meet = new PixelMeet(host);
    this.plan(PAUSE_MS);
  }

  /** A new figure takes its sheet at once, or as soon as it is here. */
  add(figure: CastFigure): void {
    const name = figure.castName, art = this.arts.get(name);
    if (art) { figure.join(art, new CastPlayer(art.art.sheet)); const more = this.arts.get(`meet/${name}`); if (more) figure.learn(more); return; }
    if (this.asked.has(name) || !this.names.has(name) || this.host.still()) return;
    this.wants(name);
    for (const film of filmNames(name)) if (!this.asked.has(film)) { this.asked.add(film); this.fetch(film); }
  }
  /** A Pawn has half of his way behind him: the films in which he becomes another figure come now, and the figures that he can become in every match. */
  private climbs(): void {
    if (this.climbed || !this.names.has('pawn') || ![...this.host.figures].some(f => typeOf(f.pieceCode) === P && f.square >= 0 && (colorOf(f.pieceCode) ? f.square < 32 : f.square > 31))) return;
    this.climbed = true; if (!riseNames().length) return;
    const set = this.host.promotes?.() ?? 'standard';
    const choices: readonly string[] = isLineup(set) ? lineupNames(set)
      : set === 'anyNonKing' || set === 'anyNonKingNoGuard' ? PROMOTIONS.filter(type => set === 'anyNonKing' || type !== G).map(type => NAMES[type])
      : ['queen', 'rook', 'bishop', 'knight'];
    for (const name of choices) this.wants(name);
    for (const film of riseNames(name => choices.includes(name))) if (!this.asked.has(film)) { this.asked.add(film); this.fetch(film); }
  }
  private climbed = false;
  private wants(name: string): void { if (this.names.has(name) && !this.asked.has(name)) { this.asked.add(name); this.fetch(name); } }
  /** An approved film, when it is here. */
  film(name: string): CastTextures | undefined { return this.arts.get(`film/${name}`); }
  /** Every sheet that this match asked for came, or is lost. */
  get whole(): boolean { return this.open === 0; }
  private open = 0;
  private fetch(name: string): void { this.open++; void loadCast(name).then(art => { this.open--; if (art && !this.gone) this.take(name, art); }); }
  /** The things that somebody loses. */
  get things(): CastTextures | undefined { return this.arts.get('meet/props'); }
  /** Bring a sheet to the graphics chip between two moves, never in one. */
  private take(name: string, art: CastArt): void {
    if (this.gone) return;
    this.climbs(); // a match can open with a Pawn far up the board
    // The figures come first, all of them; then what they need to meet each other.
    if (this.meet && !name.startsWith('meet/') && !name.startsWith('film/')) for (const more of [`meet/${name}`, 'meet/props']) if (!this.asked.has(more)) { this.asked.add(more); this.fetch(more); }
    if (!this.host.active() && !document.hidden) { this.late.set(name, art); this.plan(500); return; }
    const { sheet, numbers, width, height } = art, table = new Uint8Array(256 * 2 * 4);
    [sheet.colours.white, sheet.colours.black].forEach((list, row) => list.forEach((colour, i) => {
      if (i) table.set([1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16)).concat(255), (row * 256 + i) * 4);
    }));
    const texture = (data: Uint8Array<ArrayBuffer>, w: number, h: number, format: THREE.PixelFormat) => { const t = new THREE.DataTexture(data, w, h, format); t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; this.host.upload(t); return t; };
    const cut = new Map<string, Blocks>(), blocks = (cell: number, army: 'white' | 'black') => { const key = `${cell} ${army}`; let own = cut.get(key); if (!own) cut.set(key, own = blocksOf(art, cell, army)); return own; };
    const mine: CastTextures = { art, numbers: texture(numbers, width, height, THREE.RedFormat), colours: texture(table, 256, 2, THREE.RGBAFormat), fx: new Set(sheet.fx), blocks };
    this.arts.set(name, mine);
    for (const figure of this.host.figures) if (figure.castName === name) figure.join(mine, new CastPlayer(sheet)); else if (name === `meet/${figure.castName}`) figure.learn(mine);
  }

  private plan(ms: number): void { window.clearTimeout(this.timer); this.timer = this.gone ? 0 : window.setTimeout(this.beat, ms); }
  /** A chosen figure breathes too: begin at once. */
  wake(): void { this.quiet = 0; this.plan(BEAT_MS); }
  /** One timer for all, and only while there is something to do. It counts its own beats: no clock, no chance. */
  private readonly beat = (): void => {
    this.timer = 0;
    // A hidden page wakes nobody: it comes back with an event, as a touch does.
    if (this.gone || this.quiet >= AWAY_MS || document.hidden) { this.calm = 0; return; }
    if (this.host.still()) { if ([...this.host.figures].filter(f => f.player?.rest()).length) this.host.breathe(); return; }
    // A hidden page, a move, or a sheet over the board: nobody moves behind it.
    if (!this.host.active() || document.querySelector('dialog[open],[aria-modal="true"]')) { this.calm = 0; this.quiet += 500; this.plan(500); return; }
    for (const [name, art] of this.late) { this.late.delete(name); this.take(name, art); }
    for (const f of this.host.figures) if (!f.player) this.add(f); // motion was off when he came
    this.climbs();
    const calm = [...this.host.figures].filter(f => f.player?.idling);
    if (calm.length) {
      let changed = false;
      for (const f of calm) if (f.player!.beat(BEAT_MS)) changed = true;
      if (changed) this.host.breathe();
      this.quiet += BEAT_MS; this.calm = 0; // a chosen one: the hand decides
      this.plan(calm.some(f => f.player!.idling) ? BEAT_MS : PAUSE_MS);
      return;
    }
    // With painted quiet moments the small loop `stand` does not begin by itself: two kinds of small movement would break "one piece at a time".
    if ([...this.host.figures].some(f => f.player?.has('idle'))) { this.quiet += LOOK_MS; this.muse(); this.plan(LOOK_MS); return; }
    this.quiet += PAUSE_MS;
    if (!this.half) for (const f of nextIdlers([...this.host.figures].filter(f => f.free && f.player && !f.player.busy), this.turn++, this.host.phone() ? 2 : 3)) f.player!.stand();
    this.plan([...this.host.figures].some(f => f.player?.idling) ? BEAT_MS : PAUSE_MS);
  };

  /** Seldom, and never beside something else: a hand, a clock under ten seconds, a voice, a film, or another quiet moment. */
  private muse(): void {
    const { figures, hurried } = this.host, all = [...figures];
    if (all.some(f => f.player?.musing)) { this.since = 0; return; }
    this.since += LOOK_MS;
    if (this.down || hurried?.() || performance.now() < this.speaks || all.some(f => f.role || f.player?.picked || f.player?.busy)) { this.calm = 0; return; }
    if ((this.calm += LOOK_MS) < QUIET_MS || this.since < NEXT_QUIET_MS[this.mused.length % NEXT_QUIET_MS.length] || this.half) return;
    const next = nextQuiet(all.filter(f => f.free && f.player?.has('idle')), this.mused); if (!next?.player!.muse(this.mused.filter(f => f.castName === next.castName).length)) return;
    this.mused.push(next); this.since = 0; next.requestRender();
  }
  /** A finger, a key or a move: the quiet moment is over at once. */
  hush(): void { this.calm = 0; for (const f of this.host.figures) if (f.player?.wakes()) { f.requestRender(); this.host.breathe(); } }

  dispose(): void {
    this.gone = true; this.heard(); window.removeEventListener('pointermove', this.moved); for (const type of ['pointerup', 'pointercancel'] as const) window.removeEventListener(type, this.lifted);
    this.meet?.dispose();
    window.clearTimeout(this.timer);
    for (const type of ['pointerdown', 'keydown'] as const) window.removeEventListener(type, this.touched);
    document.removeEventListener('visibilitychange', this.touched);
    for (const { numbers, colours } of this.arts.values()) { numbers.dispose(); colours.dispose(); }
    this.arts.clear();
  }
}
