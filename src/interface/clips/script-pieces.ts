/** What the match itself does in a clip: the player's clock, the same board for the third time, and the crown of a beaten opponent. */
import type { GameRules } from '../../game-rules';
import type { Position } from '../../rules/engine';
import { GRACE_MS, SPEED_TIMES, SoloClock } from '../play/solo-clock';
import type { Clip, Play, Tap } from './script';

export interface MatchEvents {
  /** The clock from each of these times on: it runs, or it stands still. */
  times: { at: number; left: number; run: boolean }[];
  /** The clock has no time left: the player loses. */
  out?: number;
  /** The times at which the board of the start is there again. The third one is a draw. */
  same: number[];
  /** He offers his crown from `at`; the player takes it at `until`. */
  offer?: { at: number; until: number };
}

export function matchOf(clip: Clip, rules: GameRules, start: Position, plays: readonly Play[], taps: readonly Tap[], wrong: (at: number, why: string) => never): MatchEvents {
  const times: MatchEvents['times'] = [], ends = taps.filter(t => t.spot === 'end'); let out: number | undefined, same: number[] = [], offer: MatchEvents['offer'];
  if (clip.clock !== undefined) { // the match's own clock
    const { initialMs, incrementMs } = SPEED_TIMES.fast, clock = new SoloClock({ initialMs, incrementMs, leftMs: clip.clock, started: true }), note = (at: number, run: boolean) => { clock.setRunning(run, at); times.push({ at, left: clock.leftAt(at), run }); };
    note(0, true);
    for (const { at } of ends) { if (clock.expired(at)) wrong(at, 'the clock has run out'); clock.turnEnd(at); note(at, false); const reply = plays.find(p => !p.mine && p.at > at); if (reply) note(reply.at + reply.ms, true); }
    const last = times.at(-1)!, zero = last.at + last.left + GRACE_MS; if (last.run && zero < clip.ms) { if (!clock.expired(zero) || taps.some(t => t.at >= zero)) wrong(zero, 'the clock does not end the game here'); out = zero; }
  }
  const key = rules.repetitionIdentity(start), again = plays.filter(p => !p.fresh && !p.back && rules.repetitionIdentity(p.after) === key).map(p => p.at + p.ms);
  if (again.length > 1) { if (again.length > 2 || taps.some(t => t.at > again[1])) wrong(again[1], 'the third time has ended the game'); same = [0, ...again]; }
  if (clip.yields) { const last = ends.at(-1) ?? wrong(0, 'he offers his crown after a turn of the player'), yes = taps.find(t => t.spot === 'accept'); offer = { at: last.at + 350, until: yes?.at ?? clip.ms }; if (offer.until < offer.at + 1500) wrong(offer.until, 'he has not offered his crown yet'); }
  return { times, out, same, offer };
}
