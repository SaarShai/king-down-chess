/**
 * The player's turn on the board of a clip. Each tap becomes the next beat of a clip without an end, and `compile` plays
 * it through the engine: a tap that the game does not allow changes nothing. So there are no second rules here. No DOM.
 */
import { CLIPS } from './clips';
import { compile, type Beat, type Clip, type Script } from './script';
import { sqName } from '../../rules/engine';
import { TURNS, type Turn } from './turns';

/** Longer than anybody looks at one board. */
const LONG = 1e8;
/** The clip of the board on which the player acts: the size, the kings and the tray of the clip that they have just seen. */
export function boardOf(id: string, turn: Turn = TURNS[id]): Clip {
  const { hand, ...clip } = CLIPS.find(c => c.id === id)!, card = turn.taps[0];
  return { ...clip, id: `${id}-turn`, fen: turn.fen, crop: turn.crop ?? clip.crop, hero: turn.taps.find(t => /^[a-h]\d$/.test(t))!, ms: LONG, beats: [], threat: undefined, say: undefined, says: undefined, stills: undefined, rival: undefined, struck: !!turn.reply, ...hand && { hand: hand.filter(c => c === card) } };
}
const free = (s: Script) => Math.max(0, ...s.plays.map(p => p.at + p.ms));
/** Where the turn is: the moves so far, and what is chosen now. */
const keyOf = (s: Script) => { const m = s.marks.at(-1), open = m && m.to === LONG ? m : undefined; return `${s.plays.length}/${open?.selected ?? ''}/${open?.armed ? 1 : 0}`; };
/** Also whose turn it is: a Rook that moves without Haste stands on the same square as after the first of two moves, but no second one comes. */
const same = (a: Script, b: Script, n: number) => a.plays[n].after.turn === b.plays[n].after.turn && String(a.plays[n].after.board) === String(b.plays[n].after.board) && JSON.stringify(a.plays[n].after.marks) === JSON.stringify(b.plays[n].after.marks);

export type Answer = 'chosen' | 'moved' | 'done' | 'off' | 'none';
export class Attempt {
  readonly turn: Turn;
  readonly clip: Clip;
  script: Script;
  private beats: Beat[];
  /** The good turn: its script, and what is chosen before each of its taps. */
  private readonly good: Script;
  private readonly steps: string[] = [];

  constructor(readonly id: string, turn = TURNS[id], deathTouchReach?: boolean) {
    this.turn = turn; this.clip = boardOf(id, turn);
    if (deathTouchReach !== undefined) this.clip.deathTouchReach = deathTouchReach;
    this.beats = turn.foe ? [[500, 'foe', turn.foe]] : [];
    let good = this.script = this.play(this.beats); const beats = [...this.beats];
    for (const spot of turn.taps) { this.steps.push(keyOf(good)); beats.push([free(good) + 100, spot]); good = this.play(beats); }
    this.good = good;
  }
  /** The tray is the tray of the clip, so the picture keeps its height. */
  private play(beats: readonly Beat[]): Script { const { tray } = compile(CLIPS.find(c => c.id === this.id)!); return { ...compile({ ...this.clip, beats }), tray }; }
  /** The time at which the last move has ended. */
  get free(): number { return free(this.script); }
  get done(): boolean { const n = this.script.plays.length; return n === this.good.plays.length && same(this.script, this.good, n - 1); }
  /** The tap that comes next in the good turn. */
  get next(): string {
    const key = keyOf(this.script), i = this.steps.lastIndexOf(key), base = `${this.script.plays.length}/`;
    return this.turn.taps[i >= 0 ? i : Math.max(0, this.steps.findIndex(k => k.startsWith(base)))];
  }
  /** A piece, the power or a card is chosen now. */
  get chosen(): boolean { const m = this.script.marks.at(-1); return !!m && m.to === LONG; }
  /** This piece, power or card is chosen now, so that a drag can carry it. */
  holds(spot: string): boolean { const m = this.script.marks.at(-1); return this.chosen && (/^[a-h]\d$/.test(spot) ? sqName(m!.selected ?? -1) === spot : !!m!.armed && m!.selected === undefined); }
  /** A tap at the time `at`, after the last move has ended. `off`: a move that the game allows, but not the one that is wished. */
  tap(spot: string, at: number): Answer {
    const before = this.script.plays.length, beats: Beat[] = [...this.beats, [at, spot]]; let script: Script;
    try { script = this.play(beats); } catch { return 'none'; }
    this.beats = beats; this.script = script; const n = script.plays.length;
    if (n === before) return 'chosen';
    return this.done ? 'done' : n < this.good.plays.length && same(script, this.good, n - 1) ? 'moved' : 'off';
  }
  /** A tap on a figure that moves only with the power or the card: that is armed for the player, and the figure is chosen. Nothing is played. */
  pick(spot: string, at: number): Answer {
    const armed = this.tap(this.next, at); if (armed !== 'chosen' || this.holds(spot)) return armed;
    const { beats, script } = this; if (this.tap(spot, at) !== 'chosen') { this.beats = beats; this.script = script; } return 'chosen';
  }
  /** The moves of the player to tell in words. Each bite of a Beast holds the whole chain so far, so the last one tells it all, from the first board. */
  get told(): Pick<Script['plays'][number], 'before' | 'move'>[] { const mine = this.script.plays.filter(p => p.mine), last = mine.at(-1); return last?.bite ? [{ before: mine[0].before, move: last.move }] : mine; }
  /** After the good move: his king falls, or he attacks and the shield holds. A `still` board shows the good move alone. Gives the time at which all has ended. */
  end(still = false): number {
    const at = this.free, mate = this.script.rules.status(this.script.end) === 'checkmate', { reply } = this.turn; if (!mate && (still || !reply)) return at + 150;
    if (mate) { this.script = this.play([...this.beats, [at, 'end']]); return at + 2050; }
    this.script = this.play([...this.beats, [at, 'end'], [at + 150, 'foe', '', ...reply!]]); return this.free;
  }
}
