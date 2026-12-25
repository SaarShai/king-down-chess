// The meetings of two living figures on the stone board (pixel/cast/meet.ts has the beats). The board owns the move and its
// contact. Here is the clock of a meeting, in real time from the contact, and what it shows: the one who is hit, the ending of
// the winner, the thing that flies, and the figures beside them who look. A tap ends all of it but the fall, which is over at 700 ms.
import type { Vector3 } from 'three';
import { K, P, colorOf, typeOf } from '../../rules/engine';
import table from '../pixel/cast/meetings.json';
import { Reel, type CastPlayer, type CastSheet } from '../pixel/cast/clips';
import { Actor, STEP_MS, flying, kindOf, meeting, type Act, type Beat, type Clips, type Encounter, type Flying, type Meetings, type Place, type Script, type Story } from '../pixel/cast/meet';
import type { CastTextures } from './PixelCast';

const data = table as unknown as Meetings;
/** One square in art pixels, and how much longer a turn may get at the normal pace: a quarter of a second, less the frames that the waits round up to. */
const SQUARE = 76, LONGER_MS = 225;

/** What a meeting shows of a figure now. The figure reads it when it is drawn. */
export interface Role {
  act: Act;
  as: 'winner' | 'taken' | 'pushed' | 'friend';
  /** He counts from this foot, not from his own: the square of the blow. */ at?: Vector3;
  /** 0 on his own square, 1 at his place in the meeting; `bound` is the hop on the way there. */ near: number; bound: number;
}
export interface MeetFigure {
  readonly castName: string; readonly root: { position: Vector3; visible: boolean }; readonly square: number; readonly pieceCode: number;
  readonly free: boolean; player?: CastPlayer; role?: Role;
  /** The pictures of his movements, and of the ones for a meeting. */ readonly art?: CastTextures; readonly meets?: CastTextures;
  /** The way he looks: 1 to the right. */ readonly looks: number;
  gone?: () => void;
  requestRender(): void;
}
export interface MeetHost { figures: ReadonlySet<MeetFigure>; tick(run: (dt: number) => boolean): () => void; still(): boolean; /** Draw the figures and what flies again. */ breathe(): void }
export interface Bout {
  winner: MeetFigure; taken: MeetFigure; push: boolean;
  /** The squares of both, and the board before the move. */ from: number; square: number; board: ArrayLike<number>; flipped: boolean; ply: number;
  side: number; /** ms to the contact */ lead: number; pace: number;
  /** He stays on his square. */ home: boolean; /** The weapon of an Archer in another hand. */ lent: boolean;
  /** Which capture of a chain this is, and how many the move has. */ combo: number; many: number;
  /** What the game waits before the winner steps in, how long the step is, and the held picture (ms at the normal pace). */ calm: number; step: number; held: number;
}

const reels = new WeakMap<CastSheet, Map<string, Reel>>();
function reelOf(sheet: CastSheet | undefined, name: string): Reel | undefined {
  if (!sheet?.clips[name]) return;
  let own = reels.get(sheet); if (!own) reels.set(sheet, own = new Map());
  let reel = own.get(name); if (!reel) own.set(name, reel = new Reel(sheet.clips[name]));
  return reel;
}
const clipsOf = (f: MeetFigure): Clips => name => {
  const own = reelOf(f.meets?.art.sheet, name), reel = own ?? reelOf(f.art?.art.sheet, name);
  return reel && { reel, meet: !!own };
};
const beside = (a: number, b: number) => a !== b && Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3))) <= 1;

interface Part { figure: MeetFigure; actor: Actor; role: Role; end: number; /** the winner: his place in the meeting */ winner?: boolean; soft?: boolean }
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
  drop(part: Part): void {
    this.parts = this.parts.filter(p => p !== part);
    if (part.figure.role === part.role) { part.figure.role = undefined; part.figure.requestRender(); }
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
  /** So long until something of the meeting takes over from the end of his blow. */
  get next(): number { const first = this.parts.find(p => p.winner)?.actor.first; return first === undefined ? Infinity : first - this.t; }
  run(ms: number): void { if (this.fresh) { this.fresh = false; return; } this.t = this.struck ? this.t + ms + this.skip : Math.min(-.5, this.t + ms); if (this.struck) this.skip = 0; }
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
    const { winner, taken, side } = b;
    if (this.host.still() || !winner.player || !taken.player || !taken.meets || !taken.free) return;
    const dx = ((b.square & 7) - (b.from & 7)) * (b.flipped ? -1 : 1), dy = ((b.square >> 3) - (b.from >> 3)) * (b.flipped ? -1 : 1);
    const place: Place = dx ? 'right' : dy > 0 ? 'above' : 'below', chain = b.many > 1 || b.combo > 0, count = ++this.last.count;
    const longest = chain ? LONGER_MS / Math.max(3, b.many) : LONGER_MS, stay = b.home ? 0 : Math.round(Math.min(STEP_MS, b.calm + b.held + longest));
    const story = chain || b.lent ? undefined : this.story(b, place), leaves = data.pairs[`${kindOf(winner.castName)} ${kindOf(taken.castName)}`]?.leaves;
    const ends = !chain && !leaves && count - this.last.after >= 3 ? (b.home ? 0 : stay + b.step + winner.player.tail) : undefined;
    const e: Encounter = {
      attacker: winner.castName, victim: taken.castName, push: b.push, friend: b.push && colorOf(winner.pieceCode) === colorOf(taken.pieceCode), place, side, home: b.home,
      blow: b.lent ? 'shot' : undefined, story, clips: clipsOf(taken), looks: taken.looks, chain, after: ends,
    };
    const script = meeting(data, e); if (!script) return;
    // The board takes the Paladin away in its own light, as soon as he is on the square. Here he only turns to his king before it, and the king bows.
    const leaving = story?.leaves ? stay + b.step : 0;
    if (leaving) script.a = [{ do: 'face', at: leaving - 90, to: -side, hop: 1 }];
    const play = this.now = new Meeting(script, b, story, stay);
    if (script.a.length || play.instead) {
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
    if (!chain) this.beside(b, play, count);
    this.start();
    return play;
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
      if (!play.parts.length && !play.things.length) this.close(play);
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
    if (was.cell !== act.cell || was.x !== act.x || was.y !== act.y || was.up !== act.up || was.white !== act.white || was.gone !== act.gone || was.order !== act.order || was.thin !== act.thin || was.face !== act.face || play.things.length) figure.requestRender();
  }
  private close(play: Play): void { this.plays.delete(play); if (this.now === play) this.now = undefined; this.host.breathe(); }

  /** A tap, or the next move: the endings and the things are gone, and everybody stands. The one who falls ends his fall.
   * `next`: only what belongs to the last move. */
  rest(next = false): void {
    for (const play of this.plays) {
      if (next && !(play instanceof Meeting)) continue;
      if (play.things.length) this.host.breathe();
      play.things = []; play.dusts = [];
      for (const part of [...play.parts]) if (part.role.as !== 'taken' && !(next && part.soft)) play.drop(part);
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
  dispose(): void { this.end(); }
}
