import * as THREE from 'three';
import { G, LETTERS, NAMES, P, PROMOTIONS, colorOf, typeOf } from '../../rules/engine';
import { isLineup } from '../../rules/rules';
import { CastPlayer } from '../pixel/cast/clips';
import { Ending, type EndingKind } from '../pixel/cast/endings';
import { blocksOf, cardsOf, castNames, endingsOf, filmNames, loadCast, riseNames, type Blocks, type CastArt } from '../pixel/cast/load';
import { meets } from '../pixel/cast/switch';
import { IdleCast, slowDevice, type IdleHost } from '../pixel/cast/idle';
import { slowLink } from '../slow-link';
import { PixelMeet, type MeetFigure } from './PixelMeet';
export { nextIdlers, nextQuiet, slowDevice } from '../pixel/cast/idle';
export { paintEarly } from '../pixel/cast/load';

/** The pictures of one living character on the graphics chip: one byte for each pixel, and its colours in both armies. */
export interface CastTextures { quiet?: CastTextures; art: CastArt; numbers: THREE.DataTexture; colours: THREE.DataTexture; fx: ReadonlySet<string>; /** a cell as blocks for the ink of the effects */ blocks(cell: number, army: 'white' | 'black'): Blocks }
const NONE: ReadonlySet<string> = new Set();
/** How a king ends a match, as a film: its times, and the picture with its drawings. */
export interface Finale { film: Ending; art: CastTextures }
export interface CastFigure extends MeetFigure {
  readonly castName: string;
  /** He stands on a square, free to move a little: not frozen, not down, not on his way. */
  readonly free: boolean;
  join(art: CastTextures, player: CastPlayer): void;
  /** The pictures for a meeting came. */
  learn(art: CastTextures): void;
}
export interface CastHost extends IdleHost {
  figures: ReadonlySet<CastFigure>;
  upload(texture: THREE.Texture): void;
  /** `Rules.promotionSet`: what a Pawn can become in this match, also when no such piece stands on the board any more. */
  promotes?(): string;
  /** The powers of the kings and the cards in the hands. */
  powers?(): ReadonlySet<string>;
  /** Every frame, while it returns true. */
  tick(run: (dt: number) => boolean): () => void;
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
  private gone = false;
  private readonly idle: IdleCast;

  constructor(private readonly host: CastHost) {
    if (meets) this.meet = new PixelMeet(host);
    this.idle = new IdleCast(host, () => this.half, () => {
      for (const [name, art] of this.late) { this.late.delete(name); this.take(name, art); }
      for (const f of host.figures) if (!f.player) this.add(f); // motion was off when he came
      this.climbs(); this.finales();
    });
  }

  /** A new figure takes its sheet at once, or as soon as it is here. */
  add(figure: CastFigure): void {
    const name = figure.castName, art = this.arts.get(name);
    if (art) {
      const player = new CastPlayer(art.art.sheet);
      if (art.quiet) player.learnIdle(art.quiet.art.sheet);
      figure.join(art, player);
      const more = this.arts.get(`meet/${name}`); if (more) figure.learn(more);
      return;
    }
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
  /** How a king ends a match: his film, when it is here. */
  ending(king: string, kind: EndingKind): Finale | undefined {
    const name = `end/${king}-${kind}`, art = this.arts.get(name); if (!art) return;
    let film = this.endings.get(name); if (!film) this.endings.set(name, film = new Ending(art.art.sheet)); return { film, art };
  }
  private readonly endings = new Map<string, Ending>();
  /** The films of the cards and powers of this match, and then the endings of the two kings, come last and one after the other: nothing that a move needs waits for them. */
  private finales(): void {
    if (!this.whole || slowLink()) return;
    const kinds = new Set([...this.host.figures].map(f => f.castName));
    for (const name of [...cardsOf(this.host.powers?.() ?? NONE, kinds), ...[...kinds].flatMap(endingsOf)]) if (!this.asked.has(name)) { this.asked.add(name); this.fetch(name); return; }
  }
  /** An approved film, when it is here. */
  film(name: string): CastTextures | undefined { return this.arts.get(`film/${name}`); }
  /** The approved film of a card or a power, when it is here. */
  card(name: string): CastTextures | undefined { return this.arts.get(`card/${name}`); }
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
    if (this.meet && this.names.has(name)) for (const more of [`meet/${name}`, 'meet/props']) if (!this.asked.has(more)) { this.asked.add(more); this.fetch(more); }
    if (!this.host.active() || document.hidden) { this.late.set(name, art); this.idle.wake(); return; }
    const { sheet, numbers, width, height } = art, table = new Uint8Array(256 * 2 * 4);
    [sheet.colours.white, sheet.colours.black].forEach((list, row) => list.forEach((colour, i) => {
      if (i) table.set([1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16)).concat(255), (row * 256 + i) * 4);
    }));
    const texture = (data: Uint8Array<ArrayBuffer>, w: number, h: number, format: THREE.PixelFormat) => { const t = new THREE.DataTexture(data, w, h, format); t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; this.host.upload(t); return t; };
    const cut = new Map<string, Blocks>(), blocks = (cell: number, army: 'white' | 'black') => { const key = `${cell} ${army}`; let own = cut.get(key); if (!own) cut.set(key, own = blocksOf(art, cell, army)); return own; };
    const mine: CastTextures = { art, numbers: texture(numbers, width, height, THREE.RedFormat), colours: texture(table, 256, 2, THREE.RGBAFormat), fx: new Set(sheet.fx), blocks };
    this.arts.set(name, mine);
    if (name.startsWith('idle/')) {
      const who = name.slice(5);
      this.arts.get(who)!.quiet = mine;
      for (const f of this.host.figures) if (f.castName === who) f.player?.learnIdle(sheet);
      return;
    }
    if (!this.half) void art.quiet?.then(extra => { if (extra) this.take(`idle/${name}`, extra); });
    for (const figure of this.host.figures) if (figure.castName === name) figure.join(mine, new CastPlayer(sheet)); else if (name === `meet/${figure.castName}`) figure.learn(mine);
  }

  wake(): void { this.idle.wake(); }
  hush(): void { this.idle.hush(); }

  dispose(): void {
    this.gone = true;
    this.idle.dispose();
    this.meet?.dispose();
    for (const { numbers, colours } of this.arts.values()) { numbers.dispose(); colours.dispose(); }
    this.arts.clear();
  }
}
