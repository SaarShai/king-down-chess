import type { GameRules } from '../../game-rules';
import { PLAIN_KINGS } from '../../rules/rules';
import type { FrameSounds } from './frame-sound';
import { NAMES, typeOf, type Move, type Position } from '../../rules/engine';
import type { Meeting } from '../papercraft/PixelMeet';
import { tellEffect } from '../sfx';
import { movementReady, movementTrack, type EventFilter } from './movement-sound';
import { powerName } from './power-name';

const powers: Record<string, string> = {
  Freeze: 'freeze', Burn: 'burn', Strike: 'strike', Haste: 'haste-1', Mercy: 'mercy', MercyHop: 'mercy',
  DarkSink: 'darkness', Darkness: 'darkness', Firewall: 'firewall', EarthQuake: 'quake', Vault: 'hop',
  SkyLift: 'lift', IceWall: 'card-ice-wall', March: 'card-march',
};
const attacks = new Set(['queen', 'knight', 'rook', 'bishop', 'pawn', 'archer', 'maester', 'paladin', 'beast']);
const piece = (code: number) => NAMES[typeOf(code)];
const attackName = (by: string, turn: number) => by === 'queen' ? 'queen-whirl'
  : by === 'beast' && turn ? 'beast-' + Math.min(3, turn + 1) : by;

// The fall of a Pawn (or the particular figure drawn into the sheet) belongs to the film.
// Another victim brings their own fall. The Queen's flying crown belongs to the attacker.
const victimCue = (cue: string, ms: number, name: string) =>
  /^(fall-|drop-shield|dissolve|swing-up)/.test(cue) || name !== 'queen-whirl' && cue.startsWith('crown-')
  || name === 'maester' && ms === 1329;

type Player = (dt: number, pace: number) => boolean;
/** One score per board move. dt is the same elapsed time as the scene, including a rush or a pause. */
export class MovementScore {
  private captured = false;
  get owns() { return this.captured || this.attack || !!this.power; }
  private players = new Set<Player>();
  private tracks = new Set<NonNullable<ReturnType<typeof movementTrack>>>();
  private track(name: string, filter?: EventFilter) {
    const track = movementTrack(name, filter);
    if (track) this.tracks.add(track);
    return track;
  }
  /** Undo stops the sounds that have already begun their lead-in. Other moves keep their own tails. */
  cancel() {
    for (const track of this.tracks) track.cancel();
    this.king?.frames.stop();
    this.tracks.clear();
    this.players.clear();
    this.contact = undefined; this.arrival = undefined; this.stride = undefined;
  }
  private contact?: () => void;
  private arrival?: () => void;
  private effect?: ReturnType<typeof movementTrack>;
  /** The renderer gives the actual stride after the turn toward the destination. */
  stride?: (ms: number) => void;
  /** How many pieces an Earthquake moves. */
  pushed = 0;
  constructor(readonly by: string, readonly power: string | undefined, readonly attack: boolean, readonly pace: number, _card = false, private king?: { frames: FrameSounds; name: string }) {}

  private add(player: Player) {
    let life = 0;
    // A sheet can be cut short when the next figure needs its square.
    if (player(0, this.pace)) this.players.add((dt, pace) => (life += dt) < 3000 && player(dt, pace));
  }
  tick(ms: number, tempo = 1) {
    for (const play of this.players) if (!play(ms / this.pace, this.pace / tempo)) this.players.delete(play);
    return this.players.size > 0;
  }
  /** A still board shows just the event that changed the position. */
  result(turn: number) {
    if (!this.owns) return;
    const key = this.power ?? attackName(this.by, turn);
    this.track(key, boardCue)?.result();
    if (this.power) tellEffect(.26, 'elem-' + key);
  }

  /** A played card starts the board at frame 56 of its 60 fps flight. Some board drawings are shorter
   * than the reference film. Fit the approach to their actual landing and keep the tail at normal pitch. */
  cast(flat = false, distance = 0, hops = false, filmed = false) {
    const name = this.power;
    if (!name) return;
    const track = this.track(name, boardCue);
    if (!track) return;
    this.effect = track;
    const origin = name.startsWith('card-') ? 56000 / 60 : 0;
    // Its own film is on the board, and the sound was made to it: both run at one pace.
    if (filmed) { let ms = 0; tellEffect(.26, 'elem-' + name); this.add((dt, pace) => track.frame(ms += dt, pace)); return; }
    const land = ({ hop: 800, lift: 800, 'haste-1': 745, 'haste-2': 415, darkness: 1123, mercy: 978, 'card-march': 2133.3 } as Record<string, number>)[name];
    const mark = land ?? track.hit;
    const duration: Record<string, number> = flat
      ? { freeze: 280, quake: 230, burn: 400 + 38 * distance, lift: 1120, darkness: 790, 'card-march': 650, hop: 480 + 55 * distance }
      : { hop: 480, lift: 620, darkness: 560, mercy: hops ? 460 : 0, 'card-march': 230 + 80 + 230 };
    const anchors = land || name === 'burn' || name === 'strike';
    // The recordings of Hop and Mercy begin with a wind-up. The board has none: he leaves the floor at once.
    let ms = flat ? origin : ({ hop: 325, mercy: 225 } as Record<string, number>)[name] ?? origin, landed = false, scale = duration[name] && mark ? (mark - ms) / duration[name] : 1;
    // The board slides the pushed pieces for 360 ms, 70 ms apart. One or two of them stop long before the landings of the recording.
    if (name === 'quake' && !flat && this.pushed) scale = Math.max(1, 567 / (270 + 70 * this.pushed));
    tellEffect(.26, 'elem-' + name);
    if (anchors && mark) {
      this.stride = duration => { if (duration > 0 && !landed && ms < mark) scale = (mark - ms) / duration; };
      this.arrival = () => {
        if (landed) return;
        landed = true;
        ms = mark;
        track.frame(ms, this.pace);
      };
    }
    this.add((dt, pace) => {
      ms += dt * (landed ? 1 : scale);
      if (!flat && !landed && anchors && mark) ms = Math.min(mark - .01, ms);
      return track.frame(ms, landed ? pace : pace / scale);
    });
  }
  land() { this.arrival?.(); }

  /** The approach starts after the walk. A film may enter partway through a Beast bite. */
  swing(victim: string, lead: number, turn: number, choice?: string, meet?: Meeting) {
    // Burn throws from its square. It has no melee stride and carries its own clock through the hit.
    if (this.power !== 'burn') this.stride?.(lead);
    const name = choice?.startsWith('archer-') ? 'archer' : choice === 'paladin-2-rook' ? 'paladin-2' : choice ?? attackName(this.by, turn);
    if (this.king && !meet?.script.silent) {
      this.captured = this.king.frames.capture(this.king.name, lead * this.pace);
      if (this.captured) return;
    }
    const film = meet?.bout.shot?.film;
    const paired = !!film?.fall || victim === 'pawn';
    const include: EventFilter = (cue, ms) => {
      if (film && (ms < film.from || film.take.leaves && ms > film.to)) return false;
      if (name === 'paladin-2' && victim !== 'rook' && cue.startsWith('crown-')) return false;
      return paired || !victimCue(cue, ms, name);
    };
    const track = this.attack && !meet?.script.silent ? this.track(name, include) : undefined;
    const hit = track?.hit;
    let elapsed = -lead, landed = false;
    const frame = (dt: number, pace: number) => {
      elapsed = landed ? elapsed + dt : Math.min(-.01, elapsed + dt);
      if (!track || !hit) return false;
      const rate = !landed && lead > 0 ? (hit - (film?.from ?? 0)) / lead : 1;
      const t = film && meet ? meet.t : elapsed * rate;
      return track.frame(hit + t, pace / rate);
    };
    if (track) this.add(frame);
    this.contact = () => {
      if (landed) return;
      landed = true;
      elapsed = 0;
      frame(0, this.pace);
      if (paired || meet?.script.silent) return;
      // A meeting can replace a fall with its own departure, e.g. the Guard struck by a King.
      const beat = meet?.script.v.find(b => b.do === 'clip' &&
        (b.clip === 'fall' || b.clip === 'faint' || b.clip === 'fall-bare' || b.clip === 'leave'));
      if (meet && !beat) return;
      const fall = this.track('fall-' + victim);
      if (!fall) return;
      // Burn includes the example Pawn vanishing. A separate painted victim vanishes in its own fall.
      this.effect?.omit('dissolve');
      const rate = beat?.rate ?? 1, start = (beat?.at ?? 0) + (beat?.wait ?? 0);
      let since = 0;
      this.add((dt, pace) => {
        since += dt;
        const t = (meet?.t ?? since) - start;
        return t < 0 || fall.frame(t * rate + (beat?.from ?? 0), pace / rate);
      });
    };
  }
  strike() { this.land(); this.contact?.(); }
  oath() {
    const track = this.track('paladin-oath');
    let t = 0;
    if (track) this.add((dt, pace) => track.frame(t += dt, pace));
  }
}

const boardCue = (sound: string) => !sound.startsWith('card-');
export function scoreMove(rules: GameRules, before: Position, move: Move, pace: number, frames?: FrameSounds) {
  if (!movementReady() || move.pass) return;
  const by = piece(before.board[move.from]), action = powerName(rules, before, move);
  const power = action && !(action.index && action.id === 'Firewall')
    ? action.id === 'Haste' && action.index ? 'haste-2' : powers[action.id] : undefined;
  const attack = !!move.captures.length && attacks.has(by) && power !== 'burn' && power !== 'strike' && (!move.power || !!power);
  // These recordings include the victim's fall. A late file leaves the normal contact cue intact.
  const king = frames && by === 'king' && !move.power && move.captures.length
    ? { frames, name: (rules.rules.kings[before.turn]?.king ?? PLAIN_KINGS[before.turn]).toLowerCase() } : undefined;
  if (king) frames!.warmCapture(king.name);
  const card = !!move.power && !!rules.rules.hands[before.turn].length;
  if (power || card || move.captures.length) {
    const score = new MovementScore(by, power, attack, pace, card, king);
    score.pushed = move.pushes?.length ?? 0;
    return score;
  }
}
