// The meetings of two living figures on the stone board (pixel/cast/meet.ts has the beats). The board owns the move and its
// contact. Here is the clock of a meeting, in real time from the contact, and what it shows: the one who is hit, the ending of
// the winner, the thing that flies, and the figures beside them who look. A tap ends all of it but the fall, which is over at 700 ms.
import type { Vector3 } from 'three';
import { K, P, Q, colorOf, typeOf } from '../../rules/engine';
import table from '../pixel/cast/meetings.json';
import { queen } from '../pixel/cast/switch';
import { paintedMarks, Reel, type CastCell, type CastPlayer, type CastSheet } from '../pixel/cast/clips';
import type { CardFilm, CardWay } from '../pixel/cast/card-films';
import type { Film, FilmShot, Ground } from '../pixel/cast/films';
import { Actor, BEFORE, DOWN_MS, LOW, STEP_MS, flying, kindOf, meeting, reachOf, type Act, type Beat, type Clips, type Encounter, type Flying, type Meetings, type Place, type Script, type Story } from '../pixel/cast/meet';
import type { CastTextures } from './PixelCast';
import { TILE_SIZE } from './types';
import type { Stand } from './PixelGrid';

const data = table as unknown as Meetings;
/** One square in art pixels, and how much longer a turn may get at the normal pace: a quarter of a second, less the frames that the waits round up to. */
const SQUARE = 76, LONGER_MS = 225;

/** What a meeting shows of a figure now. The figure reads it when it is drawn. */
export interface Role {
  act: Act;
  as: 'winner' | 'taken' | 'pushed' | 'friend';
  /** He counts from this foot, not from his own: the square of the blow. */ at?: Vector3;
  /** 0 on his own square, 1 at his place in the meeting; `bound` is the hop on the way there. */ near: number; bound: number;
  /** The sheet of the film that shows him, and the foot from which his places count. */ film?: { art: CastTextures; from: Vector3 };
}
/** An approved film for this capture: the two figures on one clock, and how their squares lie on the screen. */
export interface Shot { film: Film; art: CastTextures; ground: Ground; /** the foot of the one who captures, before he goes */ from: Vector3; /** somebody stands on the square where the captured one lands */ crowded?: boolean; /** the window ends there: he lies so many art pixels further to the right */ inside?: number }
export interface MeetFigure {
  readonly castName: string; readonly root: { position: Vector3; visible: boolean }; readonly square: number; readonly pieceCode: number;
  readonly free: boolean; player?: CastPlayer; role?: Role;
  /** The pictures of his movements, and of the ones for a meeting. */ readonly art?: CastTextures; readonly meets?: CastTextures;
  /** The board has him on this place, and no blow of his goes on. */ there?(at: Vector3): boolean;
  /** The way he looks: 1 to the right. */ readonly looks: number; /** ... at this moment. */ readonly facing?: number;
  gone?: () => void;
  /** A film is over: he turns to his own side again. */ stood?(): void;
  requestRender(): void;
}
export interface MeetHost { figures: ReadonlySet<MeetFigure>; tick(run: (dt: number) => boolean): () => void; still(): boolean; /** Draw the figures and what flies again. */ breathe(): void }
export interface Bout {
  winner: MeetFigure; taken: MeetFigure; push: boolean;
  /** The squares of both, and the board before the move. */ from: number; square: number; board: ArrayLike<number>; flipped: boolean; ply: number;
  side: number; /** ms to the contact */ lead: number; pace: number;
  /** He stays on his square. */ home: boolean; /** The weapon of an Archer in another hand. */ lent: boolean;
  /** Which capture of a chain this is, and how many the move has. */ combo: number; many: number;
  /** Where a painted blow comes from, and who stands on that square. */ stand?: Stand & { who?: MeetFigure };
  /** The film that shows it. */ shot?: Shot;
  /** So many art pixels are left and right of the taken square, from its middle to the end of the window. */ room?: { left: number; right: number };
  /** What the game waits before the winner steps in, how long the step is, and the held picture (ms at the normal pace). */ calm: number; step: number; held: number;
}

const reels = new WeakMap<CastSheet, Map<string, Reel>>();
function reelOf(sheet: CastSheet | undefined, name: string): Reel | undefined {
  if (!sheet?.clips[name]) return;
  let own = reels.get(sheet); if (!own) reels.set(sheet, own = new Map());
  let reel = own.get(name); if (!reel) own.set(name, reel = new Reel(sheet.clips[name], paintedMarks(sheet, name)));
  return reel;
}
const clipsOf = (f: MeetFigure): Clips => name => {
  const own = reelOf(f.meets?.art.sheet, name), reel = own ?? reelOf(f.art?.art.sheet, name);
  return reel && { reel, meet: !!own };
};
/** Somebody makes room for a painted blow: from and until so many ms round the contact, and the steps there and back. */
const ROOM = { from: -230, there: 130, back: 250, home: 180 };
/** When the medal of the captured one may leave (real ms after the blow), how many squares to the right of his own one he lies then, and where the winner stands then (squares, the same way). */
export interface Medal { wait: number; x: number; by?: number }
/** The medal leaves at least so many squares beside the winner, on the side on which the captured one lies, and not in front of him. */
const CLEAR = .62;
/** `lies` and `by` in squares. He lies under the winner: to the side of the blow. */
const besideHim = (lies: number, by: number, side: number) => { const to = Math.abs(lies - by) < .1 ? side : Math.sign(lies - by); return by + to * Math.max(CLEAR, to * (lies - by)); };
/** The middle of a drawing, in art pixels to the right of the foot from which it counts. */
const middle = (cell: CastCell | undefined, face: number) => cell ? face * (cell[2] / 2 - cell[4]) : 0;
const beside = (a: number, b: number) => a !== b && Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3))) <= 1;

/** Who looks to the other side turns in more than one drawing. */
class Turns {
  readonly first = undefined;
  private since = -Infinity; private was: number;
  constructor(private face: number) { this.was = face; }
  protected look(t: number, face: number): { face: number; thin: number } {
    if (face !== this.face) { this.was = this.face; this.face = face; this.since = t; }
    return { face: t - this.since < HALF_TURN ? this.was : face, thin: t - this.since < 2 * HALF_TURN ? NARROW : 1 };
  }
}
/** A figure of a card or a power. */
class Carried extends Turns {
  constructor(readonly film: CardFilm, private readonly who: CardPart) { super(who.figure.facing ?? who.figure.looks); }
  at(t: number): Act { const { film, who } = this, act = film.act(who.clip, t, who.way, who.rank ?? 3); return { meet: false, way: false, x: 0, y: 0, up: 0, slid: 0, white: false, gone: 0, order: 0, film: act, ...this.look(t, act.face) }; }
}
/** One figure in the film of a card. `to`: the foot on which it stands at the end. `rank`: where it is drawn while it is in the air. */
export interface CardPart { figure: MeetFigure; clip: string; /** where it stands at first */ foot: Vector3; way: CardWay; to?: Vector3; rank?: number; /** the film for his own side, when they look to different ones */ film?: CardFilm }
/** A figure of a film. When he looks to the other side at its start, or turns in the air, he turns in more than one drawing. */
class Drawn extends Turns {
  constructor(private readonly shot: Shot, private readonly who: 'winner' | 'taken', looks: number, private readonly end: number) { super(looks); }
  at(t: number): Act {
    const { film, ground } = this.shot, now = Math.min(t, this.end - .01) + film.contact, act = this.who === 'winner' ? film.winner(now, ground) : film.taken(now, ground)!;
    let order = (this.who === 'winner') === (film.over === 'winner') ? 1 : -1;
    const { crowded, inside = 0 } = this.shot;
    if (this.who === 'taken' && (crowded || inside)) {
      const on = Math.min(1, Math.max(0, (t - 120) / 260)), down = Math.round((Math.abs(inside) > BEFORE ? LOW : BEFORE) * on), to = Math.round(inside * on);
      if (Math.abs(act.x) > SQUARE / 2 || Math.abs(inside) > BEFORE && on) order = 1; act.y -= down; act.floorY -= down; act.x += to; act.floorX += to;
    }
    return { meet: false, way: false, x: 0, y: 0, up: 0, slid: 0, white: false, gone: act.gone, order, film: act, ...this.look(t, act.face) };
  }
}
/** Half of a turn to the other side: narrow, and so long to the old side first. */
const HALF_TURN = 34, NARROW = .74;
const moved = (a: Act['film'], b: NonNullable<Act['film']>) => !a || a.cell !== b.cell || a.x !== b.x || a.y !== b.y || a.gone !== b.gone || a.floorX !== b.floorX || a.rank !== b.rank || a.wide !== b.wide || a.light?.cell !== b.light?.cell || !!b.arm;
interface Part { figure: MeetFigure; actor: Actor | Drawn | Carried; role: Role; end: number; /** the winner: his place in the meeting */ winner?: boolean; /** where he stands when his part is over */ to?: Vector3; soft?: boolean }
/** Some figures on one clock. */
class Play {
  t: number;
  parts: Part[] = [];
  things: { beat: Script['things'][number]; at: readonly number[] }[] = [];
  dusts: Beat[] = [];
  constructor(start: number, readonly pace: number, readonly at: Vector3 | undefined, readonly army: 'white' | 'black') { this.t = start; }
  add(figure: MeetFigure, beats: readonly Beat[], as: Role['as'], end: number, more: Partial<Part> & { at?: Vector3 } = {}): Part {
    const actor = new Actor(clipsOf(figure), beats, figure.looks), role: Role = { act: actor.at(this.t), as, at: more.at, near: 1, bound: 0 };
    const part: Part = { figure, actor, role, end, ...more };
    figure.role = role; this.parts.push(part);
    return part;
  }
  /** He plays his part of a film. */
  show(figure: MeetFigure, shot: Shot, as: 'winner' | 'taken', end: number, looks = figure.facing ?? figure.looks): Part {
    const actor = new Drawn(shot, as, looks, end), role: Role = { act: actor.at(this.t), as, near: 1, bound: 0, film: { art: shot.art, from: as === 'winner' ? shot.from : this.at!.clone().setY(shot.from.y) } }, part: Part = { figure, actor, role, end, winner: as === 'winner' };
    figure.role = role; this.parts.push(part); figure.requestRender();
    return part;
  }
  drop(part: Part): void {
    this.parts = this.parts.filter(p => p !== part);
    if (part.figure.role === part.role) { part.figure.role = undefined; part.figure.requestRender(); if (part.role.film && (part.winner || part.to)) part.figure.stood?.(); }
  }
}
/** Two figures and one blow. */
export class Meeting extends Play {
  /** The clock waits for the contact of the game. */
  private struck = false;
  private skip = 0;
  /** The picture of the contact is not drawn yet. */
  private fresh = false;
  constructor(readonly script: Script, readonly bout: Bout, readonly story: Story | undefined, /** when the winner steps in, at the normal pace */ readonly stay: number) {
    super(-bout.lead / bout.pace, bout.pace, bout.taken.root.position.clone(), colorOf(bout.taken.pieceCode) ? 'black' : 'white');
  }
  /** The board plays the contact now, and holds the picture for `held` ms at the normal pace: the clock goes on in real time. */
  contact(held: number): void { this.skip += held; if (!this.struck) { this.struck = this.fresh = true; this.t = 0; } }
  get taken(): Part | undefined { return this.parts.find(p => p.role.as === 'taken'); }
  /** How far the pushed one is on his way, 0 to 1. */
  get way(): number { const part = this.parts.find(p => p.role.as === 'pushed'); return part ? Math.min(1, Math.max(0, (part.actor.at(this.t).slid - part.actor.at(0).slid) * this.bout.side / SQUARE)) : 1; }
  /** The winner does nothing of his own blow: the story has all of it. */
  get instead(): boolean { return this.story?.attack === false; }
  private readonly waits: { t: number; go: () => void }[] = [];
  /** The clock of the meeting comes to `t` ms after the contact: the film is so far. */
  reaches(t: number): Promise<void> { return new Promise(go => { this.waits.push({ t, go }); }); }
  /** Something of the film still shows. */
  get rolls(): boolean { const { shot } = this.bout; return !!shot && !this.cut && this.t < shot.film.flown - shot.film.contact; }
  /** A tap ended what comes after the capture. */ cut = false;
  /** A painted movement says when the medal may leave, so that it does not fly over it: his blow, his fall, or the later one of both. It
   * leaves from the middle of the one who lies there. Undefined: nobody has a painted one, and it leaves as today. `follow`: as in strike(). */
  medal(follow: number): Medal | undefined {
    const { taken, bout, pace } = this, { winner, held, shot } = bout; if (!taken || bout.push) return;
    /** His painted fall: from then on he loses his dots, or the painter says when nobody stands in its way. */
    const clips = clipsOf(taken.figure), falls = this.script.v.flatMap(b => { const reel = b.do === 'clip' ? clips(b.clip!)?.reel : undefined, own = reel?.clip.medal ?? reel?.marks.fade; return own === undefined ? [] : [b.at + (b.wait ?? 0) + (own - (b.from ?? 0)) / (b.rate ?? 1)]; });
    if (shot) { // The film says when nobody stands in its way; a fall of today has its own end.
      const wait = Math.max(shot.film.medal - shot.film.contact, ...shot.film.fall ? [] : falls.length ? falls : [DOWN_MS - 120]), act = taken.actor.at(wait);
      return { wait: wait * pace, ...this.places(act, wait) };
    }
    const blow = bout.home || this.instead ? undefined : winner.player?.painted(bout.combo)?.medal(follow / pace), waits = blow === undefined ? falls : [blow + held, ...falls];
    if (!waits.length) return;
    const wait = Math.max(this.script.hit, ...waits), { side } = bout, act = taken.actor.at(wait), cell = act.cell === undefined ? undefined : (act.meet ? taken.figure.meets : taken.figure.art)?.art.sheet.cells[act.cell];
    const x = (act.x + middle(cell, act.face ?? 1)) / SQUARE;
    return { wait: (wait - this.script.hit) * pace, ...bout.home ? { x } : { x: besideHim(x, 0, side), by: 0 } };
  }
  /** Both in a film, `at` ms after the contact: the captured one as he lies there, and the winner where he has come to. */
  private places({ film: down, x }: Act, at: number): Omit<Medal, 'wait'> {
    const { side, shot } = this.bout, { film, art, ground } = shot!, { cells } = art.art.sheet, by = film.winner(Math.min(at, film.to - film.contact) + film.contact, ground), stands = (by.x - ground.x + middle(cells[by.cell!], by.face)) / SQUARE;
    return { x: besideHim((down ? down.x + middle(cells[down.cell!], down.face) : x) / SQUARE, stands, side), by: stands };
  }
  /** So long until something of the meeting takes over from the end of his blow. */
  get next(): number { const first = this.parts.find(p => p.winner)?.actor.first; return first === undefined ? Infinity : first - this.t; }
  run(ms: number): void {
    if (this.fresh) { this.fresh = false; return; } this.t = this.struck ? this.t + ms + this.skip : Math.min(-.5, this.t + ms); if (this.struck) this.skip = 0;
    for (const wait of this.waits) if (this.t >= wait.t) wait.go();
  }
}

export class PixelMeet {
  private readonly plays = new Set<Play>();
  private stop?: () => void;
  /** The stories of this match: each pair has one, and it plays one time. A replay of the same capture shows it again. */
  private readonly told = new Map<string, string>();
  private readonly last = { after: -9, bow: -9, count: 0 };
  now?: Meeting;
  constructor(private readonly host: MeetHost) {}

  /** A new match: every story can play again. */
  match(): void { this.told.clear(); this.last.after = this.last.bow = -9; this.last.count = 0; }

  /** Two living figures meet. Undefined: the board plays the capture as before. */
  open(b: Bout): Meeting | undefined {
    const { winner, taken, side, shot } = b;
    if (this.host.still() || !taken.free) return;
    if (shot?.film.fall) return this.roll(b, shot);
    if (!winner.player || !taken.player || !taken.meets) return;
    const dx = ((b.square & 7) - (b.from & 7)) * (b.flipped ? -1 : 1), dy = ((b.square >> 3) - (b.from >> 3)) * (b.flipped ? -1 : 1);
    const place: Place = dx ? 'right' : dy > 0 ? 'above' : 'below', chain = b.many > 1 || b.combo > 0, count = ++this.last.count;
    const longest = chain ? LONGER_MS / Math.max(3, b.many) : LONGER_MS, stay = shot ? this.stay(b, shot) : b.home ? 0 : Math.round(Math.min(STEP_MS, b.calm + b.held + longest));
    // An approved film is the whole capture. Of the old stories only the faint of a Queen and the farewell of a Paladin go on beside it.
    // The Queen of today throws her own crown and catches it: she has no hand for the crown of the other Queen, who loses hers as she does to everybody.
    const juggles = kindOf(winner.castName) === 'queen' && kindOf(taken.castName) === 'queen' && !!winner.player.painted(b.combo);
    const told = chain || b.lent || juggles ? undefined : this.story(b, place), story = shot && told && !told.leaves && !(told.id === 'queen faints') ? undefined : told, leaves = data.pairs[`${kindOf(winner.castName)} ${kindOf(taken.castName)}`]?.leaves;
    const ends = !shot && !chain && !leaves && count - this.last.after >= 3 ? (b.home ? 0 : stay + b.step + winner.player.tail) : undefined;
    const e: Encounter = {
      attacker: winner.castName, victim: taken.castName, push: b.push, friend: b.push && colorOf(winner.pieceCode) === colorOf(taken.pieceCode), place, side, home: b.home,
      blow: b.lent ? 'shot' : undefined, story, clips: clipsOf(taken), own: clipsOf(winner), looks: taken.looks, chain, after: ends,
      comes: b.home || b.push || b.lent ? undefined : { there: Math.max(b.calm + b.held, stay) + b.step, front: winner.player.front(b.combo) },
      lies: { room: b.room?.[side > 0 ? 'right' : 'left'] ?? Infinity, reach: (from, face, to) => { const { reel, meet } = clipsOf(taken)('fall')!; return reachOf(reel, (meet ? taken.meets! : taken.art!).art.sheet.cells, from, face, to); } },
    };
    const script = meeting(data, e); if (!script) return;
    // In the film of the hammer nothing stands still and nobody turns white: the painted fall of the Pawn begins with the blow.
    const falls = shot && script.v.find(q => q.clip === 'fall' && q.wait && e.clips('fall')?.reel.clip.painted), stop = falls ? falls.wait! : 0;
    if (falls) { script.v = script.v.filter(q => q.do !== 'flash').map(q => q === falls ? { ...q, wait: undefined } : q.at >= stop ? { ...q, at: q.at - stop } : q); script.gone! -= stop; }
    const fall = e.clips('fall')?.reel.clip.painted ? script.v.find(q => q.clip === 'fall') : undefined, file = (b.square & 7) + (b.flipped ? -side : side), there = (b.square & ~7) + file;
    if (fall && (Math.abs(e.clips('fall')!.reel.far) > SQUARE / 2 || script.v.some(q => q.do === 'move' && Math.abs(q.x ?? 0) > SQUARE / 2)) && file >= 0 && file < 8 && b.board[there] && there !== b.from) script.v.push({ do: 'move', at: fall.at + (fall.wait ?? 0) + 120, ms: 260, y: -BEFORE });
    // The board takes the Paladin away in its own light, as soon as he is on the square. Here he only turns to his king before it, and the king bows.
    const leaving = story?.leaves ? stay + b.step : 0;
    if (leaving && !shot) script.a = [{ do: 'face', at: leaving - 90, to: -side, hop: 1 }];
    const play = this.now = new Meeting(script, b, story, stay);
    if (shot) play.show(winner, shot, 'winner', shot.film.to - shot.film.contact);
    else if (script.a.length || play.instead) {
      const from: Beat[] = play.instead ? [{ do: 'clip', at: -9999, clip: 'stand', way: 1 }, { do: 'face', at: -9999, to: side }] : [];
      play.add(winner, [...from, ...script.a], 'winner', Math.max(script.end, 1), { winner: true, at: b.home ? undefined : play.at });
      if (script.a.some(q => q.soft && q.do === 'clip') && !story) this.last.after = count;
    }
    play.add(taken, script.v, b.push ? 'pushed' : 'taken', script.gone ?? script.end, { at: b.push ? undefined : play.at });
    const toward = script.v.filter(q => q.do === 'face' && q.at < 0).at(-1)?.to ?? taken.looks;
    play.things = script.things.map(beat => { const [x = 0, y = 58] = data.things[beat.name] ?? []; return { beat, at: [x * toward * taken.looks, y] }; });
    play.dusts = script.dusts;
    this.plays.add(play);
    const king = leaving && [...this.host.figures].find(f => typeOf(f.pieceCode) === K && colorOf(f.pieceCode) === colorOf(winner.pieceCode) && f.free && !f.role && f.meets);
    if (king) { const to = king.looks === side ? [] : [{ do: 'face', at: leaving - 200, to: side, hop: 1 }, { do: 'face', at: leaving + 900, to: king.looks }] as Beat[]; play.add(king, [...to, { do: 'clip', at: leaving + 220, clip: 'bow', rate: 1.5 }], 'friend', leaving + 960, { soft: true }); }
    this.aside(b, play);
    if (queen.big && typeOf(taken.pieceCode) === Q && !b.push && !chain) { if (!story) play.things = play.dusts = []; this.mourn(b, play, count); }
    else if (!chain) this.beside(b, play, count);
    this.start();
    return play;
  }

  /** So long after the contact the winner stands on the square, less the step that the board makes itself. In a chain the next capture begins then. */
  private stay({ step }: Bout, { film }: Shot): number { return film.take.leaves ? film.to - film.contact : film.bolt ? film.medal - film.contact /* an Archer takes no step: the move is over when the other one is */ : film.there - film.contact - step; }
  /** A film on one square, without a blow: a Pawn becomes another figure. `hand`: another figure stands there now, and goes on with it. */
  rise(figure: MeetFigure, film: Film, art: CastTextures, pace: number): { hand(next: MeetFigure): void } {
    this.free(figure); this.yield(figure); const play = new Play(0, pace, figure.root.position.clone(), 'white'), shot: Shot = { film, art, ground: { x: 0, up: 0, square: SQUARE, row: SQUARE }, from: play.at! };
    let part = play.show(figure, shot, 'winner', film.by.end); this.plays.add(play); this.start();
    return { hand: next => { if (!this.plays.has(play) || next === part.figure) return; part.winner = false; play.drop(part); part = play.show(next, shot, 'winner', film.by.end, film.take.side); } };
  }
  /** The film of a card or a power: its figures on one clock. The board brings them to their squares meanwhile. */
  carry(film: CardFilm, art: CastTextures, parts: readonly CardPart[], pace: number): void {
    const play = new Play(0, pace, undefined, 'white');
    for (const who of parts) {
      const { figure, to } = who; this.free(figure); this.yield(figure); const actor = new Carried(who.film ?? film, who), role: Role = { act: actor.at(0), as: 'friend', near: 1, bound: 0, film: { art, from: who.foot } };
      figure.role = role; play.parts.push({ figure, actor, role, end: film.until(who.clip), to }); figure.requestRender();
    }
    this.plays.add(play); this.start();
  }
  /** An approved film with both figures in it. */
  private roll(b: Bout, shot: Shot): Meeting {
    const { film } = shot, count = ++this.last.count, end = film.gone - film.contact, lies = film.taken(film.medal, shot.ground)!.x, to = Math.abs(lies) > SQUARE / 2 ? Math.sign(lies) : 0, file = (b.square & 7) + (b.flipped ? -to : to), there = (b.square & ~7) + file;
    // Some are thrown back, to where the winner came from: his own square is empty by then.
    shot.crowded = to !== 0 && file >= 0 && file < 8 && !!b.board[there] && there !== b.from;
    shot.inside = this.inside(b, shot);
    const play = this.now = new Meeting({ a: [], v: [], things: [], dusts: [], hit: 0, silent: false, gone: end, end: film.last - film.contact }, b, undefined, this.stay(b, shot));
    play.show(b.winner, shot, 'winner', film.rests - film.contact); play.show(b.taken, shot, 'taken', end); this.plays.add(play); this.aside(b, play);
    if (b.many < 2 && !b.combo) this.beside(b, play, count);
    this.start();
    return play;
  }
  /** How far the one who lies there has to come back so that the window does not cut him: art pixels, to the right. */
  private inside({ room }: Bout, { film, ground, art }: Shot): number {
    let left = 0, right = 0; if (!room) return 0;
    for (let t = film.contact + 380; t < film.gone; t += 30) {
      const { cell, x, face } = film.taken(t, ground)!, [, , wide = 0, , foot = 0] = cell === undefined ? [] : art.art.sheet.cells[cell];
      right = Math.max(right, x + (face > 0 ? wide - foot : foot) - room.right); left = Math.max(left, (face > 0 ? foot : wide - foot) - x - room.left);
    }
    return left - right;
  }
  /** Somebody stands where the blow comes from: he makes room for it. */
  private aside({ stand, side }: Bout, play: Play): void {
    const { who, aside } = stand ?? {};
    if (who?.free && !who.role && aside) play.add(who, [{ do: 'move', at: ROOM.from, ms: ROOM.there, x: -side * aside, lift: 3 }, { do: 'move', at: ROOM.back, ms: ROOM.home, x: side * aside, lift: 2 }], 'friend', ROOM.back + ROOM.home, { soft: true });
  }
  private story(b: Bout, place: Place): Story | undefined {
    const a = b.winner.castName, v = b.taken.castName, name = `${kindOf(a)} ${kindOf(v)}`, pair = data.pairs[name], story = pair?.stories?.[0];
    if (!story || (pair.kind === 'push') !== b.push || pair.blow === 'shot' && place !== 'right') return;
    const key = `${b.ply} ${b.from} ${b.square}`; if ((this.told.get(name) ?? key) !== key) return;
    // A square beside them, counted on the screen from the one who is hit against the blow.
    const file = (n: number) => (b.square & 7) - n * b.side * (b.flipped ? -1 : 1), at = (n: number) => file(n) < 0 || file(n) > 7 ? undefined : b.board[(b.square & ~7) + file(n)];
    if (name === 'knight maester' && at(2) !== 0) return;
    if (story.last) { let pawns = 0; for (let sq = 0; sq < 64; sq++) if (typeOf(b.board[sq]) === P && colorOf(b.board[sq]) === colorOf(b.taken.pieceCode)) pawns++; if (pawns !== 1) return; }
    if (story.leaves && ![1, 2].some(n => { const q = at(n); return !!q && typeOf(q) === K && colorOf(q) === colorOf(b.winner.pieceCode); })) return;
    this.told.set(name, key);
    // The sheet of a clip can still be on its way: then the rule plays.
    return story.beats.every(q => q.do !== 'clip' || clipsOf(q.who === 'a' ? b.winner : b.taken)(q.clip!)) ? story : undefined;
  }

  /** At most two figures on the next squares look at the blow, once. Friends of the one who falls lower their weapon after it. */
  private beside(b: Bout, play: Meeting, count: number): void {
    const near = [...this.host.figures].filter(f => f !== b.winner && f !== b.taken && f.meets && f.free && !f.role && beside(f.square, b.square) && typeOf(f.pieceCode) !== K && f.square !== b.from);
    near.sort((p, q) => Number((p.square >> 3) !== (b.square >> 3)) - Number((q.square >> 3) !== (b.square >> 3)) || p.square - q.square);
    const mourn = !b.push && count - this.last.bow >= 2; let bows = 0;
    for (const [n, f] of near.slice(0, 2).entries()) {
      const dx = play.at!.x - f.root.position.x, to = Math.abs(dx) < .05 ? f.looks : Math.sign(dx), at = -160 + 90 * n, bow = mourn && colorOf(f.pieceCode) === colorOf(b.taken.pieceCode);
      const beats: Beat[] = to !== f.looks ? [{ do: 'face', at, to, hop: 1 }] : [{ do: 'clip', at, clip: 'nod', rate: .8 }];
      let end = 720 + 60 * n;
      if (bow) { beats.push({ do: 'clip', at: 720 + 110 * bows, clip: 'bow', rate: 1.15 }); end = 720 + 110 * bows++ + 850; this.last.bow = count; }
      if (to !== f.looks) beats.push({ do: 'face', at: end - 60, to: f.looks });
      play.add(f, beats, 'friend', end, { soft: true });
    }
  }

  /** A Queen falls (PixelQueen.ts): everybody turns to her, the near ones first, and her own army bows. */
  private mourn(b: Bout, play: Meeting, count: number): void {
    this.last.bow = count;
    for (const f of this.host.figures) if (f !== b.winner && f !== b.taken && f.meets && f.free && !f.role && typeOf(f.pieceCode) !== K && f.square !== b.from) {
      const dx = play.at!.x - f.root.position.x, d = Math.hypot(dx, play.at!.z - f.root.position.z) / TILE_SIZE, to = Math.abs(dx) < .05 ? f.looks : Math.sign(dx);
      const beats: Beat[] = to !== f.looks ? [{ do: 'face', at: 70 + 46 * d, to, hop: 1 }, { do: 'face', at: 1210 + 18 * d, to: f.looks }] : [];
      if (d < 2.7) beats.push({ do: 'move', at: 24 + 34 * d, ms: 150, lift: 5 / Math.max(1, d) });
      if (colorOf(f.pieceCode) === colorOf(b.taken.pieceCode)) beats.push({ do: 'clip', at: 330 + 30 * d, clip: 'bow', rate: 1.1 });
      if (beats.length) play.add(f, beats, 'friend', 1300 + 18 * d, { soft: true });
    }
  }

  /** A king sees a check: his friends in his row look at him, the nearest first. */
  row(king: MeetFigure): void {
    if (this.host.still()) return;
    const friends = [...this.host.figures].filter(f => f !== king && f.meets && f.free && !f.role && colorOf(f.pieceCode) === colorOf(king.pieceCode) && f.square >> 3 === king.square >> 3)
      .sort((p, q) => Math.abs(p.square - king.square) - Math.abs(q.square - king.square) || p.square - q.square).slice(0, 4);
    if (!friends.length) return;
    const play = new Play(0, 1, undefined, 'white');
    for (const [i, f] of friends.entries()) {
      const to = Math.sign(king.root.position.x - f.root.position.x) || 1, at = 90 * i, back = 1100 + 60 * i, turns = to !== f.looks;
      play.add(f, [...(turns ? [{ do: 'face', at, to, hop: 1 }, { do: 'face', at: back, to: f.looks, hop: 1 }] as Beat[] : []), { do: 'clip', at: at + (turns ? 90 : 0), clip: 'see', to: 250 }, { do: 'clip', at: back, clip: 'stand' },
        { do: 'move', at: at + 90, ms: 120, x: 6 * to, lift: 3 }, { do: 'move', at: back, ms: 160, x: -6 * to, lift: 2 }], 'friend', back + 170, { soft: true });
    }
    this.plays.add(play); this.start();
  }
  /** The one who gives mate waits until the king is down, and bows to him. */
  salute(f: MeetFigure, king: MeetFigure, pace: number, from = 0): void {
    if (this.host.still() || !f.meets || !f.free) return;
    const play = new Play(from, pace, undefined, 'white'), dx = king.root.position.x - f.root.position.x, to = Math.abs(dx) < .05 ? f.looks : Math.sign(dx);
    play.add(f, [...(to !== f.looks ? [{ do: 'face', at: 0, to, hop: 2 }] as Beat[] : []), { do: 'clip', at: 60, clip: 'ready' }, { do: 'clip', at: 790, clip: 'stand' }, { do: 'clip', at: 950, clip: 'bow' }, ...(to !== f.looks ? [{ do: 'face', at: 1930, to: f.looks }] as Beat[] : [])], 'friend', 1990, { soft: true });
    this.plays.add(play); this.start();
  }
  /** The chosen one turns to the friend who protects him: I go. The friend answers in his own way: I am here. */
  greet(chosen: MeetFigure, friend: MeetFigure): boolean {
    if (this.host.still() || !chosen.meets || !friend.meets || !friend.free || friend.role || chosen.role) return false;
    const play = new Play(0, 1, undefined, 'white'), dx = friend.root.position.x - chosen.root.position.x, to = Math.abs(dx) < .05 ? chosen.looks : Math.sign(dx), after = data.figures[kindOf(friend.castName)]?.after;
    play.add(chosen, [...(to !== chosen.looks ? [{ do: 'face', at: 120, to, hop: 1 }, { do: 'face', at: 620, to: chosen.looks, hop: 1 }] as Beat[] : []), { do: 'clip', at: 150, clip: 'nod' }], 'friend', 660, { soft: true });
    if (after) play.add(friend, after.lift ? [{ do: 'move', at: 510, ms: after.ms, lift: after.lift, ease: 'lin' }] : [{ do: 'clip', at: 510, clip: after.clip, from: after.from, to: after.to, rate: after.rate }], 'friend', after.lift ? 720 : 510 + ((after.to ?? 1000) - (after.from ?? 0)) / (after.rate ?? 1), { soft: true });
    this.plays.add(play); this.start();
    return true;
  }

  private start(): void { this.stop ??= this.host.tick(dt => this.tick(dt * 1000)); }
  private tick(ms: number): boolean {
    for (const play of this.plays) {
      if (play instanceof Meeting) play.run(ms / play.pace); else play.t += ms / play.pace;
      for (const part of [...play.parts]) this.show(play, part);
      const lies = play.things.length; play.things = play.things.filter(({ beat }) => play.t < (beat.until ?? 1100));
      if (lies || play.dusts.some(d => play.t >= d.at && play.t < d.at + 400)) this.host.breathe(); // nobody may be left who asks for a picture
      const rolls = play instanceof Meeting && play.rolls; if (rolls) this.host.breathe();
      if (!play.parts.length && !play.things.length && !rolls) this.close(play);
    }
    if (this.plays.size) return true;
    this.stop?.(); this.stop = undefined;
    return false;
  }
  private show(play: Play, part: Part): void {
    const { figure, role, actor } = part, { t } = play;
    // Another movement has taken this figure over.
    if (figure.role !== role || role.as === 'friend' && (figure.player?.walking || figure.player?.blowing || figure.square < 0)) { play.drop(part); return; }
    if (t >= part.end) {
      // The board brings the winner of a film to his square by its own clock: until he is there the last drawing stays.
      const to = part.to ?? (part.winner ? play.at : undefined); if (role.film && to && t < part.end + 600 && !figure.there?.(to)) return;
      play.drop(part);
      if (role.as === 'taken') { figure.root.visible = false; figure.gone?.(); }
      return;
    }
    const was = role.act, act = role.act = actor.at(t);
    if (role.as === 'taken') figure.root.visible = true; // the board hides the card when its own time is over
    if (play instanceof Meeting && part.winner && act.cell !== undefined && !play.bout.home) {
      if (act.way || t <= 0) act.x -= SQUARE * play.bout.side;
      if (play.instead && t < 0) { const u = Math.min(1, Math.max(0, 1 - (-t - 300) / Math.max(1, play.bout.lead / play.pace - 300))); role.near = u * u * (3 - 2 * u); role.bound = 4 * u * (1 - u); } else { role.near = 1; role.bound = 0; }
    }
    if (role.as === 'pushed') act.x -= act.slid; // the board moves him over the square
    if (was.cell !== act.cell || was.x !== act.x || was.y !== act.y || was.up !== act.up || was.white !== act.white || was.gone !== act.gone || was.order !== act.order || was.thin !== act.thin || was.face !== act.face || was.stone !== act.stone || play.things.length || act.film && moved(was.film, act.film)) figure.requestRender();
  }
  private close(play: Play): void { this.plays.delete(play); if (this.now === play) this.now = undefined; this.host.breathe(); }

  /** A tap, or the next move: the endings and the things are gone, and everybody stands. The one who falls ends his fall.
   * `next`: only what belongs to the last move. */
  rest(next = false): void {
    for (const play of this.plays) {
      if (next && !(play instanceof Meeting)) continue;
      if (play.things.length) this.host.breathe();
      play.things = []; play.dusts = [];
      for (const part of [...play.parts]) if (part.role.as !== 'taken' && !(next && part.soft)) {
        // A film goes on until he stands on the square. Only what comes after it ends with the tap.
        const { shot } = (play as Partial<Meeting>).bout ?? {}, there = shot && part.winner ? shot.film.there - shot.film.contact : -Infinity; if (play.t < there) { part.end = Math.min(part.end, there); continue; }
        const to = part.to ?? (part.winner ? play.at : undefined); if (to && part.figure.there && !part.figure.there(to)) { part.end = Math.min(part.end, play.t); continue; }
        play.drop(part);
      }
      if (play instanceof Meeting) play.cut = play.t >= 0;
      if (!play.parts.length) this.close(play);
    }
  }
  /** This one moves now: he does not look or bow any more. */
  free(f: MeetFigure): void { for (const play of this.plays) for (const part of [...play.parts]) if (part.figure === f && part.role.as === 'friend') play.drop(part); }
  /** Everything ends now. */
  end(): void {
    for (const play of this.plays) for (const part of [...play.parts]) { play.drop(part); if (part.role.as === 'taken' && part.figure.square < 0) part.figure.root.visible = false; }
    this.plays.clear(); this.now = undefined; this.stop?.(); this.stop = undefined;
  }
  /** What flies now, and the dust: with the square it counts from. */
  *flying(): Iterable<{ at: Vector3; army: 'white' | 'black'; thing: Flying }> {
    for (const { t, at, army, things } of this.plays) if (at) for (const thing of things) { const now = flying(thing.beat, thing.at, t); if (now) yield { at, army, thing: now }; }
  }
  *dust(): Iterable<{ at: Vector3; x: number; ms: number }> {
    for (const { t, at, dusts } of this.plays) if (at) for (const d of dusts) if (t >= d.at && t < d.at + 330) yield { at, x: d.x ?? 0, ms: t - d.at };
  }
  /** What flies in a film now: the crown of the Rook, the petals of the rose. */
  *shots(): Iterable<{ at: Vector3; art: CastTextures; army: 'white' | 'black'; thing: NonNullable<ReturnType<Film['flies']>> }> {
    for (const play of this.plays) if (play instanceof Meeting && play.at && play.rolls) {
      const { shot, winner, taken } = play.bout, { film, art } = shot!, thing = film.flies(play.t + film.contact); if (thing) yield { at: play.at, art, army: colorOf((thing.taken ? taken : winner).pieceCode) ? 'black' : 'white', thing };
    }
  }
  /** The bolt of an Archer in a film, and the light of its hit: with the foot it counts from. */
  *bolts(): Iterable<{ at: Vector3; art: CastTextures; bolt: FilmShot }> {
    for (const play of this.plays) if (play instanceof Meeting && play.at && play.rolls) { const { film, art, ground, from } = play.bout.shot!, bolt = film.shoots(play.t + film.contact, ground); if (bolt) yield { at: bolt.of === 'taken' ? play.at : from, art, bolt }; }
  }
  /** Another movement takes him over now. */
  yield(f: MeetFigure): void { for (const play of this.plays) for (const part of [...play.parts]) if (part.figure === f && part.role.film) play.drop(part); }
  dispose(): void { this.end(); }
}
