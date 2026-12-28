/** The mark of a kept match in the save of this device. The page loads only this; the sending is in recording.ts.
 * An anonymous local reference identifies the owner of a resume. It never goes to the server. */
import type { Save } from '../screen/save';
import type { Game } from '../game';
import { toFen } from '../rules/setup';
import type { SoloRecord } from '../match/archive-format';

/** The local reference of an account on this device, and with it the sign that this device kept matches. */
export const PROFILE = 'kingdown.replay-profile.';
export type Start = Pick<SoloRecord,'level'|'seat'>;
type Ending = Pick<SoloRecord,'ending'|'finishedMs'|'playedMs'>;
export type Stamp = Start & {
  version: 1; id: string; profile: string; finish?: Ending; finalFen?:string;
};
export type DeviceSave = Save & { archive?: Stamp };
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const levels = ['beginner','casual','club'];

/** Never infer ownership from a matching position or the currently selected account. */
export function savedStamp(save?: DeviceSave | null): Stamp | undefined {
  const s = save?.archive;
  if (s && s.version === 1 && uuid.test(s.profile) && uuid.test(s.id) &&
    levels.includes(s.level) && (s.seat === 0 || s.seat === 1) &&
    save?.[s.seat === 0 ? 'white' : 'black'] === 'human' && save[s.seat === 0 ? 'black' : 'white'] === 'ai') return s;
}

/** Save the terminal facts with the device game before the last animation or a tab close. */
export function stampSave(save: DeviceSave, stamp: Stamp | undefined, game: Game, timedOut: boolean, retry: boolean) {
  if (!stamp || retry) return;
  save.archive = stamp;
  if (save.staged || save.chain || stamp.finish || !game.history.length) return;
  const ending = game.status !== 'playing' ? game.status :
    save.resigned == null ? null : save.resigned !== stamp.seat ? 'surrender' : timedOut ? 'timeout' : 'resigned';
  if (!ending || (game.status === 'playing' && !game.history.some(h => h.pos.turn === stamp.seat))) return;
  const ms = save.summary?.playedMs;
  stamp.finalFen = toFen(game.pos);
  stamp.finish = { ending,finishedMs:Date.now(), ...(ms != null && Number.isFinite(ms) && ms >= 0 && {playedMs:Math.round(ms)}) };
  return stamp;
}
