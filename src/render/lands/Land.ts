import { drawWide, margins } from './wide';
import { sceneGrid, scenery, type SceneGrid } from './scenery';
import { Wind } from '../living/wind';
import { onePixel } from '../papercraft/PixelGrid';
import { drawValley } from '../papercraft/PixelValley';
import { Alive, TICK, type Box } from './alive';
import { details } from './details';
import { edge, mixLight, setLight, setSun } from './light';
import { NO_SUN, rimOf, sunAsked, sunOf } from './sun';
import { LIVES, type Life } from './lives';
import { Living } from './living/Living';
import { livingAt } from './living/pace';
import { setSword } from './sword';
import { seatGiant, standBefore } from './giant';
import { canFit, placeFit, settle, unsettle } from './table';
import { fitting, matchFit, finishPainting, PAINT_LIMIT, type MatchFit } from './fit';
import { firstPainting } from './early';
import { layDown, meet } from './meeting';
import { dressSquares, homes, landSquare, ofLand, winSquares, halves } from './squares';
import { inTime } from '../decoration';
import { hasPainting, openPainting, wall, type Painting } from './painted';
import { landAsked, landOf, ownLand, winAsked, type LandName } from './pick';
import { PLACES, type Mood, type Picture, type Place } from './places';
import { layTiles, moveLife, SIZE, type Laid, type Scene } from './scene';
import { SCENE_LIVES, SCENES } from './scenes';

type Ink = readonly [red: number, green: number, blue: number];
const ink = (hex: string): Ink => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as unknown as Ink;
const light = ([r, g, b]: Ink) => .3 * r + .59 * g + .11 * b;
const between = (a: Ink, b: Ink, t: number) => a.map((v, i) => v + (b[i] - v) * t) as unknown as Ink;
/** A colour from three stops, by place 0 to 1. */
const onRamp = (stops: readonly string[], t: number): Ink => {
  const at = Math.min(.9999, Math.max(0, t)) * (stops.length - 1), i = Math.floor(at);
  return between(ink(stops[i]), ink(stops[i + 1]), at - i);
};

/** Oklab: equal steps look equal. */
function lab([red, green, blue]: Ink): Ink {
  const line = (v: number) => (v /= 255) > .04045 ? ((v + .055) / 1.055) ** 2.4 : v / 12.92, r = line(red), g = line(green), b = line(blue);
  const l = Math.cbrt(.4122 * r + .5363 * g + .0515 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b), s = Math.cbrt(.0883 * r + .2817 * g + .63 * b);
  return [.2105 * l + .7936 * m - .0041 * s, 1.978 * l - 2.4286 * m + .4506 * s, .0259 * l + .7828 * m - .8087 * s];
}

/** For each cell of a 32-step colour cube, the number of the nearest colour of this land. Filled as colours come up. */
export class Palette {
  readonly inks: Ink[];
  private readonly labs: Ink[];
  private readonly near = new Uint8Array(32 ** 3).fill(255);
  private readonly exact = new Map<number, number>();
  /** The colour of each number in each mood. The last number is the disc. */
  readonly moods = new Map<Mood, Ink[]>();
  constructor(readonly place: Place) {
    this.inks = place.inks.split(' ').map(h => ink('#' + h));
    this.labs = this.inks.map(lab);
    this.inks.forEach(([r, g, b], i) => this.exact.set(r << 16 | g << 8 | b, i));
    const groups = this.inks.map(c => place.group(...c)), span = new Map<string, [number, number]>();
    groups.forEach((g, i) => { const v = light(this.inks[i]), s = span.get(g) ?? [v, v]; span.set(g, [Math.min(s[0], v), Math.max(s[1], v)]); });
    for (const mood of ['calm', 'check', 'brink', 'won', 'lost'] as const) {
      const change = place.moods[mood] ?? {}, disc = change.disc ? ink(change.disc[1]) : this.inks[0];
      this.moods.set(mood, [...this.inks.map((c, i) => {
        const ramp = change[groups[i]], [low, high] = span.get(groups[i])!;
        return ramp ? onRamp(ramp, (light(c) - low) / Math.max(1, high - low)) : c;
      }), disc]);
    }
  }
  of(r: number, g: number, b: number): number {
    const own = this.exact.get(r << 16 | g << 8 | b);
    if (own !== undefined) return own;
    const cell = r >> 3 << 10 | g >> 3 << 5 | b >> 3;
    if (this.near[cell] < 255) return this.near[cell];
    const c = lab([r, g, b]);
    let best = 0, least = Infinity;
    this.labs.forEach((p, i) => { const d = (p[0] - c[0]) ** 2 + 1.4 * ((p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2); if (d < least) { least = d; best = i; } });
    return this.near[cell] = best;
  }
}

export interface Look { width: number; height: number; phone: boolean; board: { x: number; y: number; side: number } }
/** Where the painting lies on the screen. Its landmark stands in the open place between the king and the menu on a phone,
 * and between the board and the panel on a wide screen. The rest of the screen gets the painting's own edges, mirrored. */
export function layOut({ width, height, phone, board }: Look, picture: Picture): { x: number; y: number; w: number; h: number; tall: number } {
  if (phone) {
    const h = (board.y + board.side * .07) * 1.03, w = h * picture.shape;
    return { x: width * .742 - picture.mark * w, y: -h * .015, w, h, tall: Math.ceil(board.y + board.side * .36) }; // the last scene looks behind the board
  }
  const upright = width < height, middle = upright ? width * .71 : board.x + board.side * (height < 520 ? 1.27 : 1.115);
  const w = Math.max(middle / picture.mark, (width - middle) / (1 - picture.mark), (board.y + board.side * .06) / .17 * picture.shape, upright ? 0 : height * picture.shape) * (upright ? 1 : .86 * (picture.size ?? 1)); // the panel must not hide the foot of the landmark
  return { x: middle - picture.mark * w, y: 0, w, h: w / picture.shape, tall: height };
}

/** The Pixel look of a land: the same moods, weather and light, with its own drawings and colours. */
const drawnPlaces = new Map<LandName, Place>();
export function pixelPlace(name: LandName): Place {
  const known = drawnPlaces.get(name), scene = SCENES[name];
  if (known || !scene) return known ?? PLACES[name];
  const parts = scene.parts.split(' '), of = new Map(scene.inks.split(' ').map((hex, i) => [parseInt(hex, 16), parts[i]]));
  const place: Place = { ...PLACES[name], night: scene.ground, inks: scene.inks, group: (r, g, b) => of.get(r << 16 | g << 8 | b) ?? parts[0], strip: scene.main, wide: scene.wide };
  drawnPlaces.set(name, place);
  return place;
}

const pictures = new Map<string, Promise<HTMLImageElement>>();
const picture = (file: string) => pictures.get(file) ?? pictures.set(file, new Promise((done, fail) => {
  const image = new Image();
  image.onload = () => done(image);
  image.onerror = fault => { pictures.delete(file); fail(fault); }; // the next look at the board loads it again
  image.fetchPriority = 'low'; image.src = `/ui/lands/${file}.webp`;
})).get(file)!;

interface Mote { x: number; y: number; vx: number; vy: number; phase: number; life: number; age: number; size: number; falls?: string }
const GUST = 3400, STEP = 90;
const sunned = sunAsked();
/** The heights that the picture of the King opposite can have on a screen: 112 rows, each a whole number of screen pixels high. `full` is near 112px, `small` at most 90px (0: this
 *  screen has none), `low` is the one for a low window. In a box of such a height the Pixel look draws him exactly so (`fit` in interface/pixel/dress.ts). */
export function kingSizes(ratio: number): { full: number; small: number; low: number } {
  const size = (pixels: number) => 112 * pixels / ratio, few = Math.max(1, Math.floor(ratio + .4)), fewer = Math.min(few, Math.floor(ratio * 90 / 112));
  return { full: size(few), small: size(fewer), low: size(fewer || few) };
}
/** Write them for lands.css. The Pixel look fits its pictures again when the mark of the form is written. */
function seat(game: HTMLElement, always = false): void {
  const { full, small, low } = kingSizes(devicePixelRatio || 1);
  if (!always && game.style.getPropertyValue('--bust-king') === `${full}px` && game.style.getPropertyValue('--bust-king-small') === `${small}px`) return;
  for (const [key, value] of Object.entries({ '--bust-king': full, '--bust-king-small': small, '--bust-king-low': low })) game.style.setProperty(key, `${value}px`);
  if (game.dataset.form) game.setAttribute('data-form', game.dataset.form);
}

/** One land behind one board. On the pixel board one wind moves its own pixels, and a turn or a check sends a gust. On Paper
 * it moves only for a few seconds after a turn, and for a rare small event. Then no clock runs. */
class Land {
  private readonly canvas: HTMLCanvasElement;
  private readonly base: HTMLCanvasElement;
  private name?: LandName;
  private place?: Place;
  private palette?: Palette;
  private cells?: Uint8Array;
  private alive?: Alive;
  private image?: ImageData;
  private inks = new Uint32Array();
  private readonly wind = new Wind();
  private readonly living: Living;
  private idle = 0;
  private shown?: Ink[];
  /** How far the homes have run out, 0 to 1. */
  private bloom = 1;
  private mood: Mood = 'calm';
  private drawnAs = '';
  /** The table of the match on which this land stands. */
  private table?: HTMLElement;
  private view = { x: 0, y: 0, w: 1, h: 1, cols: 1, rows: 1, wide: false };
  private motes: Mote[] = [];
  private last: [number, number, number, number][] = [];
  private gustEnd = 0;
  private owed = 0;
  private event = -1;
  private turn = '';
  private timer = 0;
  private rare = 0;
  private settle = 0;
  private lost = 0;
  private failed?: LandName;
  private shift = 0;
  private then = 0;
  private gone = false;
  private stirred = 0;
  private beat = false;
  private readonly watch: MutationObserver;
  private readonly sizes: ResizeObserver;

  constructor(private readonly host: HTMLElement, private readonly board: HTMLCanvasElement, private readonly asked: LandName | 'rival', private readonly redraw: () => void) {
    const doc = host.ownerDocument;
    doc.documentElement.dataset.lands = '';
    this.canvas = doc.createElement('canvas'); this.base = doc.createElement('canvas');
    this.canvas.className = 'kd-land'; this.canvas.ariaHidden = 'true';
    this.living = new Living(this.canvas, on => { if (owner === this && !!wall.bare !== on) { wall.bare = on; this.redraw(); } });
    this.watch = new MutationObserver(records => {
      if (records.some(record => record.target !== doc.documentElement)) this.look();
      // PixelCourt publishes the final block after the board has resized.
      if (this.grid && this.grid.dot !== this.block) this.soon();
    });
    if (fitting()) this.watch.observe(doc.documentElement, { attributeFilter: ['style'] });
    this.watch.observe(doc.body, { subtree: true, attributeFilter: ['data-rival', 'data-foe', 'data-check', 'data-moment', 'data-state', 'data-court', 'data-calm', 'inert', 'data-form'] });
    this.sizes = new ResizeObserver(() => this.soon(this.canvas.hasAttribute('data-drawn') ? undefined : 0));
    this.sizes.observe(host);
    if (fitting() && this.game) this.sizes.observe(this.game);
    doc.addEventListener('visibilitychange', this.wake);
    this.look();
  }

  private get game() { return this.host.closest<HTMLElement>('.play-game'); }
  /** Reduced motion, a hidden page, or another screen over the match. */
  private get still() { return this.host.dataset.calm !== 'false' || !!this.game?.closest('[inert]'); }
  /** The first move comes before the scenery. */
  private get playable() { return this.canvas.hasAttribute('data-drawn') || !!this.game?.matches('[data-moment], [data-state=result], :has(.play-grid:not([inert]))'); }
  private get block() { return parseFloat(this.host.ownerDocument.documentElement.style.getPropertyValue('--art-pixel')) || 1; }
  private get pixel() { return this.host.dataset.court === 'pixel'; }

  /** Read the table again: which king sits opposite, whose turn it is, and what both players can see about the kings. */
  private look(): void {
    const { game } = this;
    if (!game || this.gone) return;
    const over = game.dataset.state === 'result', next = this.over && !over; this.over = over;
    if (next) { this.failed = undefined; this.plain = undefined; } // the pictures may come now
    const name = this.asked === 'rival' ? ownLand(game) ?? landOf(game.dataset.rival ?? game.dataset.foe) ?? this.name : this.asked;
    if (name && name !== this.name && name !== this.failed) this.open(name, game);
    if (!this.place) { if (this.playable && !this.failed) this.lost ||= window.setTimeout(() => this.sunset(), fitting() ? PAINT_LIMIT : 4000); return; } // nobody says who sits opposite
    if (game.dataset.land !== this.name) this.mark(game);
    if (this.painted) seatGiant(game, this.painted, this.origin);
    // The Kings meet in the land in which they will play. A trial with `?pixels=one`.
    const card = onePixel && this.pixel ? game.querySelector<HTMLElement>(':scope > .play-versus:not([data-meets])') : null, root = game.ownerDocument.documentElement;
    if (card) {
      const one = parseFloat(getComputedStyle(root).getPropertyValue('--one')) || parseFloat(root.style.getPropertyValue('--art-pixel')) || 1, { width, height } = card.getBoundingClientRect();
      meet(card, this.name!, one, !root.querySelector('.play-home'), picture, hasPainting(this.name!, Math.ceil(width / one), Math.ceil(height / one)));
    }
    const as = `${this.name} ${this.pixel} ${game.dataset.form}`, moved = game !== this.table && !!game.style.getPropertyValue('--board-y');
    // A rematch keeps the board and its land, but the table around them is a new one: it gets its places at once, before anybody sees it.
    if ((as !== this.drawnAs || moved) && this.playable) { const first = moved || !this.canvas.hasAttribute('data-drawn'); if (moved) this.table = game; this.drawnAs = as; this.dress(); this.shine(); this.soon(first ? 0 : undefined); }
    const moment = game.dataset.moment, check = [...game.querySelectorAll('.play-seat-ring[data-check=true]')];
    const mood: Mood = moment === 'win' ? 'won' : moment === 'loss' ? 'lost' : check.some(ring => !ring.closest('.play-opp')) ? 'check'
      : check.length || game.querySelector('.crown-offer') ? 'brink' : 'calm';
    if (mood !== this.mood) {
      if (this.mood === 'won') this.soon(); // whole again for the next match
      this.mood = mood; this.canvas.dataset.mood = mood;
      this.shine();
      if (this.shown) { if (mood === 'won') this.free(true); this.change(); this.gust(mood === 'calm' ? 1 : 2); if (moment && !this.still) this.event = 0; }
    }
    const own = game.querySelector<HTMLElement>('.play-result[data-kings]')?.dataset.kings ?? game.querySelector<HTMLImageElement>('.play-own img[src*="/king-"]')?.src;
    const mine = landOf(/king-(\w+)-/.exec(own ?? '')?.[1]) ?? this.mine; this.mine = mine;
    const result = moment ? undefined : game.querySelector<HTMLElement>('.play-result[data-outcome]')?.dataset.outcome; // online, a draw, or a King who gave up or ran out of time
    const end = mood === 'won' || result === 'win' ? 'won' : !homes ? undefined : mood === 'lost' || result === 'loss' ? 'lost' : result === 'draw' ? 'draw' : undefined;
    this.conquer(this.pixel ? mine : undefined, winAsked() ? end : undefined, game.dataset.state === 'result');
    if (next && homes && this.pixel && this.shown) { this.put(this.still ? 1 : 0); this.unfold(); }
    const turn = game.dataset.state === 'thinking' ? 'theirs' : 'mine';
    if (turn !== this.turn) { if (this.turn) this.gust(1); this.turn = turn; }
    this.live();
    if (!this.shown) return;
    if (this.still) this.rest(); else { if (!this.rare) this.later(true); this.wake(); }
  }

  /** The place moves during the match. For the winner, who takes the board, the still picture stands there again. */
  private live(): void {
    const { painted, game } = this;
    this.living.want(painted && !painted.panorama && !homes && livingAt(painted) && !game?.dataset.moment && game?.dataset.state !== 'result' ? painted.name : undefined, this.still, painted?.rim, this.wings);
  }

  private put(u: number): void {
    this.bloom = u; const [on, won, side] = landSquare.both.landHome.value; landSquare.both.landHome.value = [on, won, side, u];
    if (!won && !this.taking) edge.front = .5 * u; this.redraw();
  }
  private over = false;
  /** The run that goes on now, or 0. A newer one takes its place. */
  private unfolding = 0;
  private runs = 0;
  /** The match begins: while the armies rise, each home runs out from under its King. Like them, it waits for the Versus card to leave. */
  private unfold(): void {
    const { name } = this, run = this.unfolding = ++this.runs, called = performance.now(); let start = 0;
    const step = (now: number): void => {
      if (run !== this.unfolding) return;
      if (this.gone || this.name !== name || this.bloom >= 1) { this.unfolding = 0; return; }
      const card = start || now - called > 4000 ? undefined : this.game?.querySelector<HTMLElement>('.play-versus');
      if (card && !card.style.getPropertyValue('--versus-ground') && !this.taking) { requestAnimationFrame(step); return; }
      start ||= now;
      const u = Math.min(1, (now - start) / 1100); this.put(this.taking ? 1 : 1 - (1 - u) ** 2);
      if (this.bloom < 1) requestAnimationFrame(step); else this.unfolding = 0;
    };
    requestAnimationFrame(step);
  }
  /** The winner's element takes the frame of the board. It starts before him, runs both ways, and closes behind the king who fell.
   * With `&squares=home` both Kings hold their own half until then, and the winner may also be the King opposite.
   * After a draw nobody wins: both elements run to the middle of the board and stop there. */
  private conquer(mine: LandName | undefined, end: Mood | 'draw' | undefined, begin: boolean): void {
    const half = homes && this.pixel ? .5 : 0, by = mine !== this.name && (half || end === 'won') ? mine : undefined;
    const take = (u: number) => {
      const from = half * this.bloom;
      this.won = end === 'won' ? u : 0; edge.front = end === 'draw' ? from : from + ((end === 'lost' ? 0 : 1) - from) * u;
      if (homes) landSquare.both.landHome.value = [this.pixel ? 1 + Number(halves) : 0, u, end === 'draw' ? 0 : end === 'lost' ? -1 : 1, this.bloom]; else if (ofLand && by) landSquare.both.landTake.value = u;
      this.lightUp(); this.spread(edge.front); this.redraw();
    };
    if (by !== edge.next) { edge.next = by; this.taking = undefined; if (ofLand) winSquares(by); void this.challenge(); take(0); }
    if (this.taking && this.taking !== end) { this.taking = undefined; take(0); }
    if (!end || !this.pixel || !by && !homes || !begin || this.taking) return;
    this.taking = end;
    if (this.still) { take(1); return; }
    let start = 0, last = -1, asked = 0;
    const called = performance.now(), step = (now: number): void => {
      if (this.gone || edge.next !== by || this.taking !== end) return;
      // First the camera comes back from the king who fell.
      if (edge.ready === by && !this.game?.querySelector(':scope[data-finale=play], .play-sequence-skip')) start ||= now + 200;
      const u = start ? Math.min(1, Math.max(0, (now - start) / 1900)) : 0;
      if (u !== last) take((last = u) * u * (3 - 2 * u));
      else if (edge.ready !== by && now - asked > 250) { asked = now; this.redraw(); } // the frame of the winner is drawn with a picture of the board
      if (u < 1 && (start || now - called < 12_000)) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  private taking?: Mood | 'draw';
  private mine?: LandName;
  /** How far the light has gone over to the winner's land. */
  private won = 0;

  /** The painting for Paper and Painted, or the drawings for Pixel. */
  private dress(): void {
    const place = this.pixel ? pixelPlace(this.name!) : PLACES[this.name!];
    if (place === this.place) return;
    this.place = place; this.palette = new Palette(place); this.cells = this.alive = this.shown = undefined;
    if (this.game) this.mark(this.game);
  }

  private mark(game: HTMLElement): void {
    game.ownerDocument.documentElement.dataset.lands = '';
    game.dataset.land = this.name;
    if (this.canvas.parentElement !== game) game.prepend(this.canvas); // under the table, not in the board: the board's own layer lies over the king opposite
    game.style.setProperty('--land-night', this.place!.night);
    game.style.setProperty('--land-sky', this.pixel ? SCENES[this.name!]?.sky ?? this.place!.night : this.place!.night);
    game.style.setProperty('--land-steps', this.place!.paper ?? 'none');
    game.style.setProperty('--land-seat', this.pixel ? `url('/ui/lands/pixel/seat-${this.name}.webp')` : 'none');
    seat(game, true);
  }

  /** No land can come: no king, or no picture on a first visit without a network. The evening of every other match takes its place. */
  private sunset(): void {
    const { game, host } = this;
    if (!game || this.gone) return;
    delete host.ownerDocument.documentElement.dataset.lands; delete game.dataset.land; unsettle(game); if (this.pixel) game.dataset.plain = ''; seat(game, true);
    this.margin?.remove(); this.canvas.remove(); this.canvas.removeAttribute('data-drawn'); this.rest(); this.living.drop();
    this.place = this.name = this.cells = this.alive = this.shown = undefined;
    if (owner === this) { wall.now = undefined; setLight(undefined); setSun(NO_SUN); dressSquares(undefined); if (edge.next) winSquares(undefined); edge.land = edge.next = owner = undefined; edge.ask?.(); }
    this.redraw();
    if (this.pixel) void drawValley(host, parseFloat(host.ownerDocument.documentElement.style.getPropertyValue('--art-pixel')) || 1);
  }

  private open(name: LandName, game: HTMLElement): void {
    clearTimeout(this.lost);
    this.name = name; this.place = undefined; this.drawnAs = ''; this.motes = []; this.event = -1;
    this.dress(); if (!game.dataset.land) this.mark(game);
    edge.land = name; edge.ask?.();
    this.bloom = homes && this.pixel && !this.still ? 0 : 1; if (homes) landSquare.both.landHome.value = [this.pixel ? 1 + Number(halves) : 0, 0, 1, this.bloom];
    owner = this; wall.bare = false; this.shine();
  }

  /** The light on the board. It changes with the land only at the end, when nobody has to read the board. */
  private shine(): void {
    this.lightUp();
    if (ofLand) dressSquares(this.pixel ? this.name : undefined);
    this.redraw();
  }
  private lightUp(): void {
    const end = { won: [1.24, 1.06, .84], lost: [.74, .78, .88] }[this.mood as string], front = edge.next ? Math.round(this.won * 5) / 5 : 0; // five hard steps, as in the scenery
    const of = ({ light: own }: Place) => { const light = own && sunned && this.pixel ? { ...own, rim: rimOf(sunned, this.name!) } : own, board = light && !this.pixel ? { ...light, ...light.paper } : homes && light?.calm ? { ...light, ...light.calm } : light; return board && end ? { ...board, key: board.key.map((v, i) => v * end[i]), shade: board.shade.map((v, i) => v * end[i]) } : board; };
    const own = of(this.place!), next = front ? of(PLACES[edge.next as LandName]) : undefined;
    setLight(own && next ? mixLight(own, next, front) : own);
    if (sunned) { const his = this.pixel ? sunOf(sunned, this.name!, this.mine) : NO_SUN, won = front && this.pixel ? sunOf(sunned, edge.next as LandName) : his; setSun(his.map((v, k) => k === 19 ? v : v + (won[k] - v) * front)); }
  }

  /** The first drawing of a match does not wait; a change of size settles first. */
  private soon(wait = 140): void {
    clearTimeout(this.settle);
    if (!wait && this.pixel && fitting() && !this.canvas.hasAttribute('data-drawn')) { void this.draw(); return; }
    this.settle = window.setTimeout(() => void this.draw(), wait);
  }
  private plain?: HTMLElement;
  private viewport?: { width: number; height: number };
  /** Safari can give back the space its address bar occupied. Leave the board
   * and its buttons in place and reveal the ground beyond the sword. */
  private fit(box: DOMRect): MatchFit | undefined {
    const { width, height } = box;
    const fit = matchFit(width, height, devicePixelRatio);
    if (fit?.cols !== 585) { this.viewport = undefined; return fit; }
    if (width !== this.viewport?.width || height < this.viewport.height) this.viewport = { width, height };
    return height === this.viewport.height ? fit : matchFit(width, this.viewport.height, devicePixelRatio);
  }
  private tries = 0;
  private draws = 0;
  // A fallback can resize the board. Do not start the same failed load again on that resize.
  private unavailable?: string;
  private async painting(name: LandName, cols: number, rows: number, grain: number, drop: number) {
    const key = `${name}/${cols}x${rows}`;
    if (this.unavailable === key) return;
    try { return await inTime(openPainting(name, cols, rows, grain, drop)); }
    catch { this.unavailable = key; return; }
  }

  private async draw(): Promise<void> {
    const { game, place, host, name } = this;
    if (!game || !place || !host.isConnected || !this.playable) return;
    const style = getComputedStyle(game), size = (key: string) => parseFloat(style.getPropertyValue(key));
    const phone = innerWidth <= 620 && innerWidth < innerHeight, art = phone ? place.strip : place.wide;
    // The table keeps clear of a notch. The scenery goes behind it, to the edge of the glass.
    seat(game); // another screen, or a page zoom
    const box = game.getBoundingClientRect();
    const responsive = this.pixel && fitting(), run = ++this.draws;
    if (responsive) {
      const fit = this.fit(box);
      if (fit && this.plain !== game && canFit(game, fit)) {
        const { cols, dot } = fit;
        const current = this.painted;
        const same = current && current.name === name && current.cols === cols && !!current.panorama === !!fit.wide;
        const art = same && game.dataset.board ? current : await firstPainting(game, name!, fit, same ? current : undefined);
        if (this.gone || name !== this.name || run !== this.draws || !host.isConnected || game !== this.game) return;
        if (art) {
          finishPainting(game);
          art.dot = dot; art.fit = fit;
          placeFit(game, fit);
          this.show(art, box);
          return;
        }
        this.plain = game;
      }
      finishPainting(game);
      unsettle(game);
    }
    // Only the unfitted board needs the figures to report their pixel size.
    // A fitted drawing already has its dot from the camera.
    const grainSize = host.ownerDocument.documentElement.style.getPropertyValue('--art-pixel');
    if (this.pixel && !grainSize && this.tries++ < 20) { this.soon(25); return; }
    const block = parseFloat(grainSize) || 1;
    const drop = this.pixel && !responsive ? settle(game, name!, Math.ceil((box.right + box.x) / block), Math.ceil((box.bottom + box.y) / block), block) : undefined;
    const own = host.getBoundingClientRect(), side = size('--board') || own.width, width = box.right + box.x, height = box.bottom + box.y;
    const at = layOut({ width, height, phone, board: { x: box.x + (size('--board-x') || own.x - box.x), y: box.y + (size('--board-y') || own.y - box.y), side } }, art);
    // A pixel of the land is as large as a pixel of the figures.
    const grain = this.pixel ? block : phone ? Math.max(1 / devicePixelRatio, .6) : 1;
    if (this.pixel) void drawValley(host, block);
    const cols = Math.ceil(width / grain), drawnHere = this.pixel ? SCENES[name!] : undefined, tall = drawnHere ? height : at.tall, rows = Math.ceil(Math.min(tall, height) / grain);
    const laid = drawnHere ? layTiles({ cols, rows, board: { x: (box.x + size('--board-x')) / grain, y: (box.y + size('--board-y')) / grain, side: side / grain } }, drawnHere) : undefined;
    const shownArt = laid ? drawnHere![laid[0].tile as 'main' | 'wide'] : art, files = laid ? [...new Set(laid.map(l => l.tile))] : [art.file];
    if (drop !== undefined) {
      const art = await this.painting(name!, cols, rows, grain, drop);
      if (this.gone || name !== this.name || run !== this.draws || !host.isConnected) return;
      if (art) { this.show(art, box); return; }
      unsettle(game);
    }
    if (this.pixel) game.dataset.plain = ''; if (wall.now) { wall.now = undefined; this.redraw(); edge.ask?.(); } // a phone turned on its side: else the board keeps the painted squares of the old size under its figures
    this.margin?.remove(); this.grid = undefined; this.painted = undefined; this.living.drop(); if (game.dataset.board) { delete game.dataset.board; game.style.removeProperty('--bust-wall'); seatGiant(game, undefined, box); }
    let images: Map<string, HTMLImageElement>;
    try { images = new Map(await Promise.all(files.map(async file => { const image = await picture(laid ? `pixel/${name}-${file}` : file); await image.decode?.(); return [file, image] as const; }))); } catch { if (name === this.name && run === this.draws) { this.failed = name; this.sunset(); } return; } // the next match tries again
    if (this.gone || name !== this.name || run !== this.draws || !host.isConnected) return;
    if (cols !== this.view.cols || rows !== this.view.rows) { this.motes = []; this.event = -1; }
    this.view = laid ? { x: laid[0].x, y: laid[0].y, w: SIZE[laid[0].tile][0], h: SIZE[laid[0].tile][1], cols, rows, wide: laid[0].tile === 'wide' } : { x: at.x / grain, y: at.y / grain, w: at.w / grain, h: at.h / grain, cols, rows, wide: !phone };
    for (const c of [this.canvas, this.base]) { c.width = cols; c.height = rows; }
    Object.assign(this.canvas.style, { left: `${-box.x}px`, top: `${-box.y}px`, width: `${cols * grain}px`, height: `${rows * grain}px`, imageRendering: this.pixel ? 'pixelated' : '',
      maskImage: phone && !laid ? 'linear-gradient(#000 70%, #000c 0 76%, #0009 0 82%, #0006 0 88%, #0003 0 94%, #0000 0)' : '' }); // no hard edge in the narrow strips beside the board
    const g = this.base.getContext('2d', { willReadFrequently: this.pixel })!;
    if (laid) this.lay(g, laid, images, drawnHere!); else this.stretch(g, images.get(art.file)!, place.night);
    this.last = [];
    if (this.pixel) {
      const { data } = g.getImageData(0, 0, cols, rows), cells = this.cells = new Uint8Array(cols * rows), palette = this.palette!;
      for (let i = 0, j = 0; j < cells.length; i += 4, j++) cells[j] = palette.of(data[i], data[i + 1], data[i + 2]);
      if (shownArt.disc) {
        const { x, y, w, h } = this.view, [dx, dy, dr] = shownArt.disc, r = dr * w + 1.2, cx = x + dx * w, cy = y + dy * h, dark = palette.inks.filter(c => light(c) < 14).length, [tx, ty, slope] = shownArt.spire ?? [0, 9, 0];
        for (let row = Math.floor(cy - r); row <= cy + r; row++) for (let col = Math.floor(cx - r); col <= cx + r; col++)
          if (row >= 0 && row < rows && col >= 0 && col < cols && Math.hypot(col + .5 - cx, row + .5 - cy) < r && Math.abs(col + .5 - x - tx * w) >= (row + .5 - y - ty * h) * slope && cells[row * cols + col] < dark) cells[row * cols + col] = palette.inks.length;
      }
      this.shown = this.palette!.moods.get(this.mood)!;
      if (this.mood === 'won') this.free();
      this.enliven(shownArt, laid ? SIZE[laid[0].tile] : [images.get(art.file)!.naturalWidth, images.get(art.file)!.naturalHeight], box, own, laid);
      this.fill();
    } else {
      this.cells = this.alive = undefined; this.shown = this.palette!.moods.get(this.mood)!;
      if (this.mood !== 'calm') this.recolour(g);
      if (this.mood === 'won') this.free();
    }
    this.all();
    this.canvas.dataset.drawn = '';
    this.wake();
    if (this.bloom < 1 && !this.unfolding) this.unfold();
    if (!this.rare && !this.still) { this.gust(1); this.later(true); }
  }

  /** The painted board of the winner, ready before it is needed. */
  private async challenge(): Promise<void> {
    const { painted } = this, by = edge.next; if (!painted) return;
    painted.next = undefined; if (!by) { this.spread(0); return; }
    const next = await openPainting(by as LandName, painted.cols, painted.rows, painted.dot, painted.drop, !!painted.panorama).catch(() => undefined);
    if (this.gone || this.painted !== painted || edge.next !== by || !next) return;
    painted.next = next; edge.ready = by; this.spread(edge.front); edge.ask?.();
  }
  private origin = { x: 0, y: 0 };
  private spreadTo = 0;
  /** What of the frame lies beside the board's own layer goes over to the winner with it. */
  private spread(u: number): void {
    const { painted } = this, next = painted?.next, when = painted?.when;
    if (!painted || u === this.spreadTo) return;
    // With reduced motion the winner can arrive before the camera computes
    // the travel times. The complete laptop frame needs no intermediate mask.
    if (painted.panorama && next?.panorama && u >= 1) {
      drawWide(this.base.getContext('2d')!, painted.view, next.panorama.edge, undefined, this.grid);
      this.spreadTo = u; this.all(); return;
    }
    if (u && !(next && when)) return;
    const { cols, rows } = painted, g = this.base.getContext('2d')!, over = g.createImageData(cols, rows), ink = new Uint32Array(over.data.buffer), own = new Uint32Array(painted.rim.data.buffer), his = next && new Uint32Array(next.rim.data.buffer);
    for (let i = 0; i < ink.length; i++) ink[i] = his && when![i] < u ? his[i] : own[i];
    this.film ??= document.createElement('canvas'); this.film.width = cols; this.film.height = rows; this.film.getContext('2d')!.putImageData(over, 0, 0);
    if (painted.panorama) drawWide(g, painted.view, painted.panorama.edge,
      next?.panorama && when && u ? { frame: this.film, next: next.panorama.edge, when, progress: u } : undefined, this.grid);
    else this.compose(g, painted, this.film);
    this.spreadTo = u; this.all();
  }
  private margin?: HTMLCanvasElement;
  private wings = 0;
  private grid?: SceneGrid;
  /** Mirror only the view, on the same grid as the moving centre. */
  private extend(art: Painting, box: DOMRect): void {
    const grid = this.grid;
    this.wings = 0;
    if (!grid || art.panorama) { this.margin?.remove(); return; }
    const { x, y, cols, rows, dot } = grid;
    const left = Math.ceil((box.left + x) / dot), top = Math.ceil((box.top + y) / dot);
    const w = Math.ceil((innerWidth - box.left - x) / dot) + left, h = Math.ceil((innerHeight - box.top - y) / dot) + top;
    if (left <= 0 && top <= 0 && left + cols >= w && top + rows >= h) { this.margin?.remove(); return; }
    this.wings = Math.max(0, left, w - left - cols);
    const margin = this.margin ??= document.createElement('canvas');
    margin.width = w; margin.height = h; margin.className = 'kd-margin'; margin.ariaHidden = 'true';
    Object.assign(margin.style, { left: `${x - left * dot}px`, top: `${y - top * dot}px`, width: `${w * dot}px`, height: `${h * dot}px` });
    const g = margin.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
      const x = left + dx * cols, y = top + dy * rows;
      if ((!dx && !dy) || x >= w || y >= h || x + cols <= 0 || y + rows <= 0) continue;
      g.setTransform(dx ? -1 : 1, 0, 0, dy ? -1 : 1, x + (dx ? cols : 0), y + (dy ? rows : 0));
      g.drawImage(art.view, 0, 0, cols, rows);
    }
    // Leave the moving sky uninterrupted. On the other lands the last
    // roof or tree recedes into shadow, beyond the ends of the painting.
    if (this.wings && art.name !== 'sky') {
      g.resetTransform();
      g.fillStyle = '#100e20';
      for (let i = 0; i < this.wings; i += 4) {
        g.globalAlpha = .73 * (1 - Math.exp(-i / 42));
        g.fillRect(left - i - 4, 0, 4, h);
        g.fillRect(left + cols + i, 0, 4, h);
      }
      g.globalAlpha = 1;
    }
    if (this.canvas.previousSibling !== margin) this.canvas.before(margin);
  }
  private compose(g: CanvasRenderingContext2D, art: Painting, frame: HTMLCanvasElement): void {
    g.imageSmoothingEnabled = false;
    g.drawImage(art.view, 0, 0, g.canvas.width, g.canvas.height);
    g.drawImage(frame, 0, 0, g.canvas.width, g.canvas.height);
  }
  private film?: HTMLCanvasElement;
  /** The board of a painter: the place with its frame, dot for dot. The squares and the pieces stand before it on the board's own layer. */
  private painted?: Painting;
  private show(art: Painting, box: DOMRect): void {
    const { dot, fit } = art;
    const x = fit?.x ?? -box.x, y = fit?.y ?? -box.y;
    if (this.painted && this.painted !== art) this.living.drop();
    if (fit) art.view = scenery(art.view, !!art.panorama, art.name);
    const grid = this.grid = fit ? sceneGrid(fit, this.board.getBoundingClientRect(), box, this.block, devicePixelRatio) : undefined;
    const area = grid ?? { x, y, cols: art.cols, rows: art.rows, dot };
    this.extend(art, box);
    standBefore(art, this.game?.dataset.rival ?? this.game?.dataset.foe); this.painted = wall.now = art; this.cells = this.alive = undefined; this.motes = []; this.event = -1; this.shown = this.palette!.moods.get('calm')!;
    const step = area.dot;
    const { across, above } = art.panorama ? margins(area, box, innerWidth, innerHeight) : { across: 0, above: 0 };
    const width = area.cols + across * 2, height = area.rows + above * 2;
    this.view = { ...this.view, cols: width, rows: height };
    for (const c of [this.canvas, this.base]) { c.width = width; c.height = height; }
    Object.assign(this.canvas.style, { left: `${area.x - across * step}px`, top: `${area.y - above * step}px`, width: `${width * step}px`, height: `${height * step}px`, imageRendering: 'pixelated', maskImage: '' });
    const g = this.base.getContext('2d')!;
    if (art.panorama) drawWide(g, art.view, art.panorama.edge, undefined, grid);
    else this.compose(g, art, art.frame);
    this.all(); this.canvas.dataset.drawn = ''; if (this.game) { delete this.game.dataset.plain; this.game.dataset.board = 'painted'; this.game.style.setProperty('--bust-wall', `${(art.edge + 5) * dot + y}px`, 'important'); }
    this.origin = { x: -x, y: -y }; if (this.game) seatGiant(this.game, art, this.origin);
    if (this.bloom < 1 && !this.unfolding) this.unfold();
    this.spreadTo = 0; if (edge.next) void this.challenge();
    this.redraw(); edge.ask?.(); this.live();
  }

  /** The drawings of the Pixel look, block for block. Flat sky and flat ground fill the rest. */
  private lay(g: CanvasRenderingContext2D, laid: readonly Laid[], images: ReadonlyMap<string, HTMLImageElement>, scene: Scene): void {
    const { y, h, cols, rows } = this.view;
    g.imageSmoothingEnabled = false;
    g.fillStyle = scene.sky; g.fillRect(0, 0, cols, rows); g.fillStyle = scene.ground; g.fillRect(0, y + h, cols, rows);
    layDown(g, laid, images, scene);
  }
  /** One painting for Paper and Painted, and its mirror where the screen is wider or taller. Whole pixels only, or the join shows as a line. */
  private stretch(g: CanvasRenderingContext2D, image: HTMLImageElement, night: string): void {
    const { x, y, w, h, cols, rows } = this.view, left = Math.round(x), top = Math.round(y), across = Math.round(w), tall = Math.round(h);
    g.imageSmoothingQuality = 'high'; g.fillStyle = night; g.fillRect(0, 0, cols, rows);
    for (const down of [0, 1]) for (const turn of [0, -1, 1]) {
      if (turn < 0 && left <= 0 || turn > 0 && left + across >= cols || down && top + tall >= rows) continue;
      g.save(); g.translate(left + (turn < 0 ? 0 : turn * 2 * across), top + tall * down * 2); g.scale(turn ? -1 : 1, down ? -1 : 1);
      g.drawImage(image, 0, 0, across, tall); g.restore();
    }
  }

  /** The chain of the floating castle breaks: the sky beside it takes its place, and its links fall. */
  private free(fall = false): void {
    if (this.painted) return;
    const { cells } = this, { x, y, w, h, cols, rows, wide } = this.view, chain = (wide ? this.place!.wide : this.place!.strip).chain;
    if (!chain) return;
    const [x0, x1] = [chain[0], chain[2]].map(v => Math.round(x + v * w)), [y0, y1] = [chain[1], chain[3]].map(v => Math.min(rows, Math.round(y + v * h)));
    if (x0 < 1 || x1 >= cols) return;
    // Streaks of cloud from both sides, of uneven length.
    const g = this.base.getContext('2d')!;
    for (let row = y0; cells && row < y1; row++) for (let col = x0; col < x1; col++) cells[row * cols + col] = cells[row * cols + (col - x0 < row * 5 % (x1 - x0 + 1) ? x0 - 1 : x1)];
    for (let col = x0; !cells && col < x1; col++) for (const from of [x0 - 1, x1]) {
      g.globalAlpha = from < x0 ? 1 : (col - x0 + .5) / (x1 - x0);
      g.drawImage(this.base, from, y0, 1, y1 - y0, col, y0, 1, y1 - y0);
    }
    g.globalAlpha = 1;
    if (cells && fall) this.enliven(wide ? this.place!.wide : this.place!.strip); else if (!cells) this.all();
    if (fall && !this.still) for (let i = 0; i < 7; i++) this.motes.push({ x: (x0 + x1) / 2 - 1 + i % 2, y: y0 + (i + .5) / 7 * (y1 - y0), vx: i % 2 ? 5 : -5, vy: -8, phase: 0, life: 1.7, age: 0, size: wide ? 2 : 3, falls: i % 2 ? '#33415c' : '#55657f' });
  }

  /** What moves in this land. Behind the stones nobody sees a thing, so nothing moves there. */
  private enliven(art: Picture, painted?: readonly [number, number], box?: DOMRect, own?: DOMRect, laid?: readonly Laid[]): void {
    if (painted && box && own) {
      const { cols, rows, x, y, w, h } = this.view, grain = (box.right + box.x) / cols;
      this.stage = { cols, rows, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), size: painted,
        light: [...this.palette!.inks.map(light), 0], group: [...this.palette!.inks.map(c => this.place!.group(...c)), 'disc'], warm: [...this.palette!.inks.map(([r, g, b]) => Math.max(r, g) - b > 34), false],
        seen: (a, b) => { const u = (a * grain - own.x) / own.width, v = (b * grain - own.y) / own.height; return !(v > .13 && v < .93 && u > .07 - .05 * v && u < .93 + .05 * v); } };
    }
    if (laid) { const [mark] = laid, lives = SCENE_LIVES[this.name!]; this.lives = laid.flatMap(l => (lives?.[l.tile] ?? []).map(life => moveLife(life, l.x - mark.x, l.y - mark.y, l.flip ? SIZE[l.tile][0] : 0))); }
    else if (painted) this.lives = LIVES[this.name!][art === this.place!.wide ? 'wide' : 'strip'];
    if (this.cells && this.stage) this.alive = new Alive({ ...this.stage, cells: this.cells }, this.lives);
  }
  private lives: readonly Life[] = [];
  private stage?: Omit<ConstructorParameters<typeof Alive>[0], 'cells'>;

  /** The kept picture in the colours of this moment. */
  private fill(): void {
    if (this.painted) return;
    const { alive, shown } = this, { cols, rows } = this.view, cells = alive?.out ?? this.cells;
    if (!cells || !shown) return;
    if (this.image?.width !== cols || this.image.height !== rows) this.image = new ImageData(cols, rows);
    this.inks = Uint32Array.from(shown, ([r, g, b]) => (255 << 24 | Math.round(b) << 16 | Math.round(g) << 8 | Math.round(r)) >>> 0);
    this.paint([0, 0, cols, rows]);
  }
  private paint([x, y, w, h]: Box): void {
    const { alive, image, inks } = this, { cols } = this.view, cells = alive?.out ?? this.cells;
    if (!image || !cells) return;
    const out = new Uint32Array(image.data.buffer);
    for (let row = y; row < y + h; row++) for (let i = row * cols + x, end = i + w; i < end; i++) out[i] = inks[cells[i]];
    this.base.getContext('2d')!.putImageData(image, 0, 0, x, y, w, h);
  }
  /** The Paper painting keeps its brush strokes. Each point moves by the same step as its nearest colour of the palette. */
  private recolour(g: CanvasRenderingContext2D): void {
    const image = g.getImageData(0, 0, this.view.cols, this.view.rows), { data } = image, palette = this.palette!, to = palette.moods.get(this.mood)!;
    const steps = palette.inks.map((c, i) => c.map((v, k) => to[i][k] - v));
    for (let i = 0; i < data.length; i += 4) {
      const step = steps[palette.of(data[i], data[i + 1], data[i + 2])];
      data[i] += step[0]; data[i + 1] += step[1]; data[i + 2] += step[2];
    }
    g.putImageData(image, 0, 0);
  }
  private all(): void {
    const g = this.canvas.getContext('2d')!;
    g.drawImage(this.base, 0, 0); this.last = [];
  }

  /** The colours change in five hard steps, as a screen of that time did it. */
  private change(): void {
    clearTimeout(this.shift);
    if (!this.pixel) { void this.draw(); return; }
    const from = this.shown!, to = this.palette!.moods.get(this.mood)!, count = this.still ? 1 : 5;
    let n = 0;
    const next = () => {
      if (this.gone || !this.cells) return;
      this.shown = ++n >= count ? to : from.map((c, i) => between(c, to[i], n / count));
      this.fill(); this.all();
      if (n < count) this.shift = window.setTimeout(next, STEP);
    };
    next();
  }

  /** A few seconds of weather. */
  private gust(strength: number): void {
    if (this.painted) this.living.gust(strength > 1 ? 1 : .85);
    if (this.still || this.painted || !this.canvas.hasAttribute('data-drawn')) return;
    const now = performance.now();
    this.stirred = now; this.gustEnd = now + GUST * strength; this.wind.blow(now, strength > 1 ? 1 : .8);
    this.run();
  }
  /** The small thing that a patient player finds. */
  private later(first = false): void {
    clearTimeout(this.rare);
    this.rare = window.setTimeout(() => {
      this.rare = 0;
      if (this.still) return; // look() starts it again
      if (this.host.isConnected && this.mood !== 'won' && !this.painted) { this.event = 0; this.run(); }
      this.later();
    }, (first ? 14 : 38) * 1000 + Math.random() * 22000);
  }
  private rest(): void {
    clearTimeout(this.timer); clearTimeout(this.rare); this.timer = this.rare = 0; edge.wind = edge.beat = 0; this.motes = []; this.event = -1;
    if (this.last.length) this.all();
  }
  private run(): void {
    if (this.timer) return;
    this.then = performance.now();
    this.timer = window.setTimeout(this.frame, TICK);
  }
  private readonly wake = () => { if (this.alive && !this.gone && !this.still && !document.hidden) this.run(); };

  private readonly frame = (): void => {
    this.timer = 0;
    if (this.gone || !this.host.isConnected || this.still) { this.rest(); return; }
    if (document.hidden) return; // the page wakes it
    if (document.querySelector('dialog[open],[aria-modal="true"]')) { this.then = performance.now(); this.timer = window.setTimeout(this.frame, 500); return; }
    const now = performance.now(), dt = Math.min(.2, (now - this.then) / 1000), place = this.place!, { weather } = place, { x, y, w, h, cols, rows, wide } = this.view, art = wide ? place.wide : place.strip;
    this.then = now;
    if (now < this.gustEnd) {
      this.owed += dt * weather.count / 3.2;
      const [x0, y0, x1, y1] = art.drift, any = (a: number, b: number) => a + Math.random() * (b - a);
      for (; this.owed >= 1; this.owed--) this.motes.push({ x: Math.max(0, Math.min(cols, x + any(x0, x1) * w)), y: y + any(y0, y1) * h, vx: any(...weather.x), vy: any(...weather.y), phase: any(0, 6), life: any(...weather.life), age: 0, size: any(0, 4) < 1 ? weather.size[1] : weather.size[0] });
    }
    const g = this.canvas.getContext('2d')!, dot = this.pixel ? 1 : 2;
    for (const [a, b, c, d] of this.last) g.drawImage(this.base, a, b, c, d, a, b, c, d);
    this.last = [];
    if (this.alive) {
      if (now > this.idle) { if (this.idle) this.wind.blow(now, .5 + Math.random() * .25); this.idle = now + 11000 + Math.random() * 9000; }
      // One hand-over for all parts: each one alone costs a phone as much as the whole.
      const moved = this.alive.tick(now, this.wind);
      if (moved.length) {
        const a = Math.min(...moved.map(m => m[0])), b = Math.min(...moved.map(m => m[1])), c = Math.max(...moved.map(m => m[0] + m[2])) - a, d = Math.max(...moved.map(m => m[1] + m[3])) - b;
        this.paint([a, b, c, d]); g.drawImage(this.base, a, b, c, d, a, b, c, d);
      }
    }
    // The frame of the board lives in the same wind. Every second picture is enough, and none after a minute without a turn.
    if (this.pixel) {
      const wind = Math.max(0, this.wind.at(now, .5, 1) - .2);
      edge.wind = wind; edge.beat = now / 1000 % 3600;
      if ((this.beat = !this.beat) && now - this.stirred < 60_000 && (this.name === 'flame' || edge.next === 'flame' || wind > 0 && (this.name !== 'frost' || (edge.next ?? 'frost') !== 'frost'))) edge.ask?.(); // ice does not move
    }
    const block = (a: number, b: number, c: number, d: number, colour: string) => {
      a = Math.round(a); b = Math.round(b);
      if (a + c <= 0 || b + d <= 0 || a >= cols || b >= rows) return;
      g.fillStyle = colour; g.fillRect(a, b, c, d); this.last.push([Math.max(0, a), Math.max(0, b), c, d]);
    };
    const disc = weather.drawn && art.disc ? [x + art.disc[0] * w, y + art.disc[1] * h, art.disc[2] * w] : undefined;
    this.motes = this.motes.filter(m => {
      m.age += dt;
      if (disc) {
        const dx = disc[0] - m.x, dy = disc[1] - m.y, far = Math.hypot(dx, dy), pull = (12 + 260 / (far + 6)) * m.age * .8;
        if (far < disc[2]) return false;
        m.vx += (dx / far * pull - m.vx) * .2; m.vy += (dy / far * pull - m.vy) * .2;
      }
      if (m.falls) m.vy += 95 * dt;
      m.x += m.vx * dt; m.y += m.vy * dt;
      if (m.age > m.life || m.y > rows + 2 || m.y < -4) return false;
      block(m.x + Math.sin(m.age * 1.7 + m.phase) * weather.sway, m.y, this.pixel ? 2 : m.size * 2, this.pixel ? m.size : m.size * 2, m.falls ?? weather.inks[Math.min(weather.inks.length - 1, Math.floor(m.age / m.life * weather.inks.length))]);
      return true;
    });
    if (this.event >= 0) {
      this.event += dt;
      const spot = art.spot, on = details[this.name!](this.event, (a, b, c, d, colour) => block(Math.round(x + spot[0] * w) + a * dot, Math.round(y + spot[1] * h) + b * dot, c * dot, d * dot, colour), wide, this.pixel);
      if (!on) this.event = -1;
    }
    if (this.alive || this.motes.length || this.event >= 0 || now < this.gustEnd) this.timer = window.setTimeout(this.frame, TICK);
  };

  close(): void {
    this.gone = true;
    this.watch.disconnect(); this.sizes.disconnect(); document.removeEventListener('visibilitychange', this.wake);
    for (const t of [this.timer, this.rare, this.settle, this.shift, this.lost]) clearTimeout(t);
    // A replacement board may already own the same game element.
    const game = this.game ?? this.table;
    if (game && (owner === this || !owner || (owner.game ?? owner.table) !== game)) {
      setSword(game);
      seatGiant(game, undefined, { x: 0, y: 0 });
    }
    this.living.drop(); this.margin?.remove(); this.canvas.remove();
    if (owner === this) { wall.now = undefined; setLight(undefined); setSun(NO_SUN); dressSquares(undefined); if (edge.next) winSquares(undefined); edge.land = edge.next = owner = undefined; edge.ask?.(); } // the next board can already stand in its own land
  }
}
let owner: Land | undefined;

/** Called once for each board. The land goes with its board. */
export function openLand(canvas: HTMLCanvasElement, redraw: () => void): () => void {
  const host = canvas.parentElement, asked = landAsked();
  if (!host || !asked) return () => {};
  const land = new Land(host, canvas, asked, redraw);
  return () => land.close();
}
