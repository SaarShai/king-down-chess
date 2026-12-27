// When two characters meet: who does what, and when. No picture, no board and no clock in here, as in clips.ts.
// meetings.json (tools/meet-sheets.mjs writes it) knows each pair by its rule: the kind of blow, the weight of the one who is hit,
// what he loses. Fifteen pairs have a story of their own. `meeting()` makes the beats of one meeting from it, and an `Actor` says
// which drawing of a figure shows at a moment.
// Times are milliseconds from the contact (0) at the normal pace. Lengths are art pixels, one square is 76. A blow goes to the
// right; for a blow to the left everything is turned round.
import { FALL_BREAK_MS, type CastSheet, type Reel } from './clips';
import type { FilmAct } from './films';
import table from './meetings.json';
import { paintedAsked } from './painted';

export type Blow = 'cut' | 'smash' | 'shot' | 'maul' | 'magic';
export type Place = 'right' | 'above' | 'below';
export type Ease = 'out' | 'io' | 'in' | 'lin';
/** ms, x, y, turn in steps of 30 degrees, ease, height of the arc. */
export type Key = readonly [ms: number, x: number, y: number, turn: number, ease?: Ease, arc?: number];
export interface Beat {
  who?: 'a' | 'v'; do: 'clip' | 'face' | 'move' | 'shake' | 'flash' | 'gone' | 'come' | 'front' | 'over' | 'back' | 'thing' | 'dust'; at: number;
  ms?: number; clip?: string; from?: number; to?: number; rate?: number; wait?: number; x?: number; y?: number; lift?: number; hop?: number; ease?: Ease;
  /** The clip brings its own way: he still counts from the square that he came from. */ way?: number; own?: number;
  /** Only an ending: a tap ends it. */ soft?: boolean;
  /** `front`: also while he goes. `over`: before all others, and behind the winner. */ stays?: boolean;
  name?: string; keys?: readonly Key[]; fly?: readonly [number, number]; turn?: number; low?: number; lie?: number; until?: number; n?: number;
}
export interface Story { id: string; beats: readonly Beat[]; before?: boolean; attack?: boolean; silent?: boolean; rule?: boolean; nothing?: boolean; end?: number; last?: boolean; leaves?: boolean }
export interface Pair {
  kind: 'capture' | 'push' | 'mate'; blow: Blow; weight: Weight; prop?: string | null; leaves?: boolean;
  blowByKing?: Record<string, Blow>; stories?: readonly Story[];
}
type Weight = 'light' | 'middle' | 'heavy';
interface Hit {
  push: readonly number[]; lift: number; shake: readonly number[]; stop: number; hit: number; fly: readonly number[]; dust: number;
  room: number; roomMs: number; front: number; behind: number; spin: number;
}
interface After { clip: string; from?: number; to?: number; rate?: number; lift?: number; ms?: number }
interface Brace { x: number; hop: number; late: number; clip?: string; from?: number; to?: number; rate?: number }
export interface Meetings {
  pairs: Record<string, Pair>;
  grammar: Record<Blow, Record<string, Record<Weight, Hit>>>;
  figures: Record<string, { brace: Brace; after: After | null }>;
  push: { at: number; ms: Record<Weight, number> };
  things: Record<string, readonly number[]>;
}

/** The figure is gone at this moment, always (a painted fall has its own end). What he lost is gone at the other one. */
export const DOWN_MS = 700, TAIL_MS = 1100;
/** From here on the winner steps onto the square: before it he would hide the one he hit. */
export const STEP_MS = 420;
/** The ending of the winner begins here, or when his blow is over; later than the second one it does not begin at all. */
const AFTER_MS = 780, AFTER_LAST_MS = 1120;
const TURN_MS = 50, NARROW = .74, SQUARE = 76;
/** The one who is hit makes room for the one who takes his square: from this moment of his painted fall on he lies, the outer dots of the two may meet by
 * so many, and he goes no further than this. */
const ROOM = { lies: 300, slack: 6, far: 68 };
/** Somebody stands where a fallen one lies, or the window ends there: he lies so many art pixels nearer to the viewer, before the feet of the other one. */
export const BEFORE = 14, LOW = 26;
/** Struck from behind in their own fall: they are turned round first. */
const BACK = new Set(['beast', 'paladin']);
/** His own fall shows what he loses, or he keeps it. */
const KEEPS = new Set(['pawn', 'queen', 'paladin', 'knight', 'maester', 'beast', 'ogre']);
/** These blows throw his thing far away. After the others his own fall tells its own joke. */
const THROWS = new Set<Blow>(['smash', 'maul', 'magic']);

/** The painted faint of a captured Queen (clip `faint`, 1390 ms). It is a story of the pair, so the board goes dark round her and no petals
 * take her place. She sinks away from the one who takes her square, fans herself on the floor, and is gone. She goes half onto the next
 * square, and somebody can stand there who would hide her fan: when he steps in she comes before all others, and stays behind him. Without the painted sheet
 * there is no such clip, and the pair plays as today. The pairs with a story of their own keep it. */
const FAINT: Story = { id: 'queen faints', before: false, end: 1480, beats: [
  { who: 'v', do: 'face', at: -230, to: -1, hop: 1 }, { who: 'v', do: 'flash', at: 0, ms: 50 }, { who: 'v', do: 'clip', at: 0, clip: 'faint', wait: 50 },
  { who: 'v', do: 'move', at: 50, ms: 200, x: 10 }, { who: 'v', do: 'move', at: 330, ms: 290, x: 36, ease: 'io' }, { who: 'v', do: 'back', at: 0 }, { who: 'v', do: 'over', at: STEP_MS }, { who: 'v', do: 'gone', at: 1160, ms: 280 },
] };
export function withFaint(pairs: Meetings['pairs']): void { for (const [name, pair] of Object.entries(pairs)) if (name.endsWith(' queen') && pair.kind === 'capture') pair.stories ??= [FAINT]; }
if (paintedAsked()) withFaint((table as unknown as Meetings).pairs);

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const EASE: Record<Ease, (u: number) => number> = { out: u => 1 - (1 - u) ** 3, io: u => u * u * (3 - 2 * u), in: u => u * u * u, lin: u => u };
export const kindOf = (name: string) => name.startsWith('king-') ? 'king' : name;

/** The clips of one figure: his own ones and the ones for a meeting (`meet`), which are in another picture. */
export type Clips = (name: string) => { reel: Reel; meet: boolean } | undefined;

/** How far somebody reaches to a side (1 right, -1 left) of the foot where a clip began, from its moment `from` on, when he looks to `face`. */
export function reachOf(reel: Reel, cells: CastSheet['cells'], from: number, face: number, side: number): number {
  return Math.max(...reel.clip.frames.slice(reel.index(from)).map(([cell, x]) => { const [, , w, , pivot] = cells[cell]; return side * face * x + (side === face ? w - pivot : pivot); }));
}
/** What a figure shows at a moment. `x` and `y` are art pixels to the right and up the board, `up` is over the ground. */
export interface Act {
  /** Undefined: no clip of a meeting plays, so he keeps his own drawing. */ cell?: number; meet: boolean; clip?: string; way: boolean;
  x: number; y: number; up: number; /** the part of x that is no drawing: a slide */ slid: number;
  /** 1 looks to the right. */ face?: number; /** in the middle of a turn he is drawn narrow */ thin: number;
  white: boolean; gone: number; /** painted: how wide his shade is, and how many dots the stone under him is up */ wide?: number; stone?: number; /** 1 before the other one, -1 behind him, .5 behind him and before all others */ order: number;
  /** An approved film shows him (films.ts): his drawing and his place come from it. */ film?: FilmAct;
}
/** A figure with a list of beats. `looks`: the way he looks before the first one. */
export class Actor {
  private readonly beats: readonly Beat[];
  constructor(private readonly clips: Clips, beats: readonly Beat[], private readonly looks: number) { this.beats = [...beats].sort((a, b) => a.at - b.at); }
  at(t: number): Act {
    let x = 0, y = 0, up = 0, slid = 0, white = false, gone = 0, order = 0, stays = false, face = this.looks, turned = false, clip: Beat | undefined, turn: { ms: number; from: number } | undefined;
    for (const b of this.beats) {
      if (b.at > t + .01) break;
      const u = t - b.at, v = b.ms ? clamp(u / b.ms) : 1;
      switch (b.do) {
        case 'clip': clip = b; break;
        case 'face':
          turned = true;
          if (b.to !== face) turn = { ms: u, from: face };
          face = b.to!;
          if (b.hop && u < 90) up += b.hop * Math.sin(Math.PI * u / 90);
          break;
        case 'move': { const e = EASE[b.ease ?? 'out'](v); slid += (b.x ?? 0) * e; y += (b.y ?? 0) * e; up += (b.lift ?? 0) * Math.sin(Math.PI * v); break; }
        case 'shake': if (v < 1) x += b.x! * (Math.floor(u / 42) % 2 ? 1 : -1); break;
        case 'flash': white = v < 1; break;
        case 'gone': gone = v; break;
        case 'come': gone = 1 - v; break;
        case 'front': order = 1; stays = !!b.stays; break;
        case 'over': order = .5; stays = true; break;
        case 'back': order = -1; break;
      }
    }
    const thin = turn && turn.ms < TURN_MS ? NARROW : 1, seen = turn && turn.ms < TURN_MS / 2 ? turn.from : face;
    const act: Act = { meet: false, way: false, x: x + slid, y, up, slid, face: turned || clip ? seen : undefined, thin, white, gone, order: gone > 0 && !stays ? -1 : order };
    const found = clip && this.clips(clip.clip!);
    if (!clip || !found) return act;
    const { reel, meet } = found; let ms = Math.max(0, t - clip.at - (clip.wait ?? 0)) * (clip.rate ?? 1) + (clip.from ?? 0);
    if (!reel.clip.loop) ms = Math.min(ms, (clip.to ?? reel.ms) - 1, reel.ms - 1);
    act.wide = reel.wide(ms); act.stone = reel.stone(ms);
    act.cell = reel.cell(ms); act.meet = meet; act.clip = clip.clip; act.way = !!clip.way;
    act.x += seen * reel.foot(ms, 1) * (clip.own ?? 1); act.up += reel.foot(ms, 2);
    return act;
  }
  /** Something of him still has to come, or moves. */
  busy(t: number): boolean {
    return this.beats.some(b => b.at + (b.ms ?? (b.do === 'clip' ? this.long(b) : b.do === 'face' ? 90 : 0)) > t);
  }
  private long(b: Beat): number {
    const reel = this.clips(b.clip!)?.reel; if (!reel || reel.clip.loop) return 0;
    return (b.wait ?? 0) + (Math.min(b.to ?? reel.ms, reel.ms) - (b.from ?? 0)) / (b.rate ?? 1);
  }
  /** When his first clip begins. */
  get first(): number | undefined { return this.beats.find(b => b.do === 'clip')?.at; }
}

/** What somebody lost: where it is and how it is turned (0 to 11), `ms` in the meeting. */
export interface Thing extends Beat { name: string }
export interface Flying { name: string; x: number; y: number; turn: number; gone: number; flip: boolean }
/** `at`: where the thing sits on him, for the way he looks. */
export function flying(thing: Thing, at: readonly number[], t: number): Flying | undefined {
  const u = t - thing.at, end = thing.until ?? TAIL_MS;
  if (u < 0 || t >= end) return;
  const gone = clamp((t - end + 160) / 160); let x: number, y: number, turn: number;
  if (thing.keys) {
    const { keys } = thing; [, x, y, turn] = keys[0];
    for (let i = 1; i < keys.length; i++) {
      const a = keys[i - 1], b = keys[i]; if (t < a[0]) break;
      const w = clamp((t - a[0]) / (b[0] - a[0])), e = EASE[b[4] ?? 'lin'](w);
      x = a[1] + (b[1] - a[1]) * e; y = a[2] + (b[2] - a[2]) * e + (b[5] ?? 0) * 4 * w * (1 - w); turn = w >= 1 ? b[3] : a[3] + Math.round((b[3] - a[3]) * w);
    }
  } else {
    // It falls, bounces once, and lies.
    const g = 900, [vx, vy] = thing.fly!, [x0, y0] = at, low = thing.low ?? 3, spin = thing.turn ?? 14;
    const first = (vy + Math.sqrt(vy * vy + 2 * g * Math.max(0, y0 - low))) / g, second = .72 * Math.sqrt(2 * Math.max(1, y0 + vy * vy / 2 / g) / g), v = u / 1000;
    if (v < first) { x = x0 + vx * v; y = y0 + vy * v - g * v * v / 2; turn = Math.trunc(v * spin); }
    else if (v < first + second) { const w = (v - first) / second; x = x0 + vx * first + vx * .35 * (v - first); y = low + 4 * w * (1 - w) * g * second * second / 8; turn = Math.trunc(first * spin + (v - first) * 8 * Math.sign(spin)); }
    else { x = x0 + vx * first + vx * .35 * second; y = low; turn = thing.lie ?? 3; }
  }
  return { name: thing.name, x, y, turn: ((turn % 12) + 12) % 12, gone, flip: (thing.x ?? 1) < 0 };
}

export interface Encounter {
  /** Their characters, as in the sheets. */
  attacker: string; victim: string;
  /** He pushes him to the next square and takes nothing. */ push?: boolean; /** ... and it is a friend: no white. */ friend?: boolean;
  place: Place; /** 1: the blow goes to the right */ side: number;
  /** He strikes from his own square and stays there. */
  home?: boolean;
  /** Somebody else's weapon (a Control shot). */
  blow?: Blow;
  story?: Story;
  /** The one who is hit: his clips, and the way he looks now. */
  clips: Clips; looks: number; /** The clips of the one who captures. */ own?: Clips;
  /** One of more captures in a move: only the blow, no turn before it and no ending. */
  chain?: boolean;
  /** The winner plays a small ending of the rule, and his own blow is over then. */
  after?: number;
  /** He takes the square: when he stands there (ms after the contact), and how far he reaches before the middle of it. */
  comes?: { there: number; front: number };
  /** How far the one who is hit reaches to a side in his fall, from a moment on, and how many art pixels there are on the side of the blow from the
   * middle of the square to the end of the window. */
  lies?: { room: number; reach(from: number, face: number, side: number): number };
}
export interface Script {
  a: Beat[]; v: Beat[]; things: Thing[]; dusts: Beat[];
  /** The moment of the white and of the sound. */ hit: number;
  silent: boolean;
  /** He is moved to the next square and stays: his way there, 0 to 1, ends then. */ slide?: number;
  /** He is gone then. A pushed one stays. */ gone?: number;
  end: number;
}

/** The beats of one meeting: the cell of the rule, or the story, or both. */
export function meeting(data: Meetings, e: Encounter): Script | undefined {
  const { side, story, chain } = e, name = kindOf(e.attacker), pair = data.pairs[`${name} ${kindOf(e.victim)}`];
  if (!pair || !e.push && pair.kind !== 'capture') return;
  const blow = e.blow ?? pair.blowByKing?.[e.attacker.slice(5)] ?? pair.blow, cell = data.grammar[blow][e.place][pair.weight], shot = blow === 'shot', { push } = e;
  const { figures } = data, { brace } = figures[kindOf(e.victim)], upright = shot && e.place !== 'right';
  // A shot up or down the board leaves him as he stands.
  const toward = upright ? e.looks : -side, a: Beat[] = [], v: Beat[] = [], things: Thing[] = [], dusts: Beat[] = [];
  let bent = 0;
  /** He was painted from the contact to the floor, with his own way: the rule only strikes him. */
  /** A story that throws his hat was written for the fall without one (`fall-bare`): he keeps that, or two hats fly. */
  const hatless = story?.beats.some(b => b.do === 'thing' && b.name === `${e.victim}-hat`) && e.clips('fall-bare');
  const painted = !push && !hatless && (!story || story.rule) && e.clips('fall')?.reel.clip.painted ? e.clips('fall')!.reel : undefined;
  /** Struck from behind he looks the way the blow goes, or he falls towards it. */
  const looks = painted?.marks.back && !upright ? side : toward;
  const ending = () => {
    const after = figures[name]?.after, told = story?.beats.some(b => b.who === 'a' && b.do === 'clip');
    if (e.after === undefined || !after || told || pair.leaves || e.after > AFTER_LAST_MS) return;
    const at = Math.max(AFTER_MS, e.after + 1);
    if (after.lift) a.push({ do: 'move', at, ms: after.ms, lift: after.lift, ease: 'lin', soft: true });
    else a.push({ do: 'clip', at, clip: after.clip, from: after.from, to: after.to, rate: after.rate, soft: true });
  };
  if (painted) { if (e.looks !== looks) v.push({ do: 'face', at: chain ? -40 : -230, to: looks, hop: chain ? 0 : 2 }); }
  else if (!chain && (!story || story.before !== false)) {
    const start = (shot ? -460 : -300) + brace.late, own = brace.clip && e.clips(brace.clip) ? brace : undefined;
    bent = upright ? 0 : brace.x * side;
    if (e.looks !== toward && e.victim !== 'guard') v.push({ do: 'face', at: start, to: toward, hop: 2 });
    v.push({ do: 'clip', at: start + 70, clip: own?.clip ?? 'see', from: own?.from, to: own?.to, rate: own?.rate });
    if (brace.x || brace.hop) v.push({ do: 'move', at: brace.late < 150 ? start + 70 : -110, ms: brace.late < 150 ? 120 : 100, x: bent, lift: brace.hop });
  }
  if (painted) {
    // The light of the blow and his last dots can be in his drawings: then nothing waits, nobody turns white, and the game breaks nothing.
    const { marks: { fade, flash }, far } = painted, stop = fade === undefined ? cell.stop : 0, end = stop + painted.ms;
    // He lands on the next square. Somebody can stand there: from the middle of his way he is in front of him, or only a boot of him is seen.
    const away = Math.abs(far) > SQUARE / 2 ? painted.first(0, f => Math.abs(f[1]) > Math.abs(far) / 2) : undefined;
    if (!e.friend && !flash) v.push({ do: 'flash', at: 0, ms: Math.min(50, stop) });
    // He falls where he stood, and the other one comes there: while he is hit he slides to the next square, so that nobody stands in him.
    // At the end of the window he keeps his dots inside, and lies before the feet of the other one.
    const { comes, lies } = e, goes = comes && lies && !shot && away === undefined ? clamp(comes.front + lies.reach(ROOM.lies, looks, -side) - ROOM.slack, 0, ROOM.far) : 0;
    const left = lies ? lies.room - lies.reach(ROOM.lies, looks, side) : Infinity, x = away === undefined ? Math.min(goes, Math.max(0, left)) : Math.min(0, left);
    if (goes || x) {
      const ms = clamp(((comes?.there ?? STEP_MS) - stop) * .55, 160, 320), low = goes - x > ROOM.slack;
      v.push({ do: 'move', at: stop, ms, x: side * x, y: low ? -LOW : 0 }, { do: low ? 'front' : 'over', at: stop + ms / 3, stays: true });
    }
    v.push({ do: 'clip', at: 0, clip: 'fall', wait: stop }, { do: 'back', at: 0 }, ...(away === undefined ? [] : [{ do: 'front', at: stop + away, stays: true } as Beat]), fade === undefined ? { do: 'gone', at: end - FALL_BREAK_MS, ms: FALL_BREAK_MS } : { do: 'gone', at: end, ms: 1 });
    ending();
  } else if (!story || story.rule) {
    const { stop, hit } = cell, high = stop + hit, thrown = !story?.nothing && !!pair.prop && pair.prop !== 'eyes' && THROWS.has(blow) && !KEEPS.has(e.victim) && !e.victim.startsWith('king-');
    /** The story throws his hat: then he has none on his head. */ const worn = story?.beats.some(b => b.do === 'thing' && b.name === `${e.victim}-hat`);
    const bare = (thrown || worn) && e.clips('fall-bare') ? '-bare' : '', taken = `hit${bare}`;
    if (chain && e.looks !== toward) v.push({ do: 'face', at: -40, to: toward });
    if (!e.friend) v.push({ do: 'flash', at: 0, ms: Math.min(50, stop) });
    v.push({ do: 'clip', at: 0, clip: e.clips(taken) ? taken : 'hit', wait: stop, rate: 1.3 });
    if (push) {
      const { at, ms } = data.push;
      v.push({ do: 'move', at, ms: ms[pair.weight], x: SQUARE * side }, { do: 'clip', at: high + 40, clip: 'stand' });
      for (let i = 0; i < 3; i++) dusts.push({ do: 'dust', at: at + 10 + i * 90, x: (-6 + 24 * i) * side, n: 5 });
    } else {
      const shoved = cell.push[0] * side;
      v.push({ do: 'move', at: stop, ms: cell.lift < 8 ? 230 : hit + 90, x: shoved, y: cell.push[1], lift: cell.lift });
      if (cell.shake[0]) v.push({ do: 'shake', at: stop, ms: cell.shake[1], x: cell.shake[0] });
      const fall = e.clips(`fall${bare}`) ?? e.clips('fall'); if (!fall) return;
      const clip = `fall${bare}`, { reel } = fall, front = !BACK.has(e.victim);
      if (front && (blow === 'cut' || shot || blow === 'smash')) {
        v.splice(v.findIndex(b => b.clip === taken || b.clip === 'hit'), 1);
        v.push({ do: 'clip', at: 0, clip, wait: stop, from: bare ? 70 : undefined, rate: clamp(Math.min(reel.ms, 760) / (DOWN_MS - 40 - stop), 1, 1.4) });
      } else {
        if (!front) v.push({ do: 'face', at: high, to: -toward });
        v.push({ do: 'clip', at: high, clip, from: 80, rate: clamp((Math.min(reel.ms, 780) - 80) / (DOWN_MS - 60 - high), 1, 1.4) });
      }
      // He leaves room for the one who takes his square, and goes down in front of him.
      const own = reel.far * (front ? -1 : 1), room = cell.room - own - Math.abs(cell.push[0]) - bent * side;
      if (room > 0 && !shot && !e.home) v.push({ do: 'move', at: stop + (blow === 'magic' ? hit : 60), ms: cell.roomMs, x: side * room });
      if (cell.spin && front && !shot) v.push({ do: 'face', at: stop + 10, to: -toward }, { do: 'face', at: stop + 10 + cell.spin / 2, to: toward });
      // The fist and the point stay before him until he has moved.
      v.push({ do: 'front', at: cell.front }, { do: 'gone', at: DOWN_MS - 200, ms: 200 });
      if (!shot) v.push({ do: 'back', at: cell.behind });
      if (thrown) {
        const thing = pair.prop === 'hat' ? `${e.victim}-hat` : pair.prop!;
        if (data.things[thing]) things.push({ do: 'thing', name: thing, at: stop, fly: [cell.fly[0] * side, cell.fly[1]], turn: 14 * side, low: thing === 'spear' ? 4 : thing === 'hammer' ? 5 : 3, lie: thing === 'crown' || thing === 'chain' ? 0 : thing === 'hammer' ? 1 : 3 });
      }
      for (let i = 0; i < cell.dust; i++) dusts.push({ do: 'dust', at: stop + 30 + i * 170, x: [-4, 10, 16][i] * side, n: 4 + 2 * i });
      ending();
    }
  }
  for (const beat of story?.beats ?? []) {
    if (painted?.marks.fade !== undefined && beat.do === 'gone' && beat.who === 'v') continue; // his own drawings end him
    const b = { ...beat };
    if (b.do === 'face') b.to = b.to! * side;
    // A story was written for the fall of before, with its own light and its own end: a painted fall keeps that one for it.
    if (b.clip === 'fall' && (b.who === 'a' ? e.own : e.clips)?.('leave')) b.clip = 'leave';
    if (b.x !== undefined && b.do !== 'shake') b.x *= side;
    if (b.do === 'thing') { if (story!.rule && b.name === `${e.victim}-hat`) b.at = Math.min(b.at, 50); if (side < 0) { b.x = -1; b.keys = b.keys?.map(([ms, x, y, turn, ...rest]) => [ms, -x, y, turn, ...rest] as Key); } things.push(b as Thing); }
    else if (b.do === 'dust') dusts.push(b);
    else (b.who === 'a' ? a : v).push(b);
  }
  const flash = v.find(b => b.do === 'flash'), gone = v.filter(b => b.do === 'gone').at(-1), last = v.filter(b => b.do === 'move' && b.x).at(-1);
  return {
    a, v, things, dusts, silent: !!story?.silent, hit: flash?.at ?? 0,
    slide: push ? last!.at + last!.ms! : undefined, gone: push ? undefined : gone!.at + gone!.ms!,
    end: story?.end ?? (things.length || a.length ? TAIL_MS : push ? 900 : painted ? Math.max(gone!.at + gone!.ms!, DOWN_MS) + 40 : DOWN_MS + 40),
  };
}
