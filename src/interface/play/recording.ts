/**
 * A finished match with the Bot goes to the account of the player who started it. Nothing happens until the server keeps
 * matches. main.ts says when a match starts, comes back and saves; account/recording.ts sends.
 */
import type { SessionRecorder } from '../../account/recording';
import { savedStamp, stampSave, type Stamp, type Start } from '../../account/recording-stamp';
import type { SkillName } from '../../ai/skill';
import type { Game } from '../../game';
import type { Save } from '../../screen/save';

export function matchRecording(session: () => SessionRecorder | undefined, owner: () => string | null) {
  let stamp: Stamp | undefined, begun: SessionRecorder | undefined;
  /** The account can answer after the first move. The match then belongs to the player who was signed in at its start, never to another one. */
  let waits: Start & { owner: string } | undefined;
  function take() {
    const now = session();
    if (!waits || !now) return;
    if (now.owner === waits.owner) { begun = now; stamp = now.begin(waits); }
    waits = undefined;
  }
  const clear = () => { stamp = begun = waits = undefined; };
  return {
    clear,
    start(seat: 0 | 1, level: SkillName) {
      clear();
      const player = owner();
      if (player && (level === 'beginner' || level === 'casual' || level === 'club')) waits = { owner: player, seat, level };
      take();
    },
    /** The saved match comes back. A match without a mark began signed out, or before the server kept matches. */
    resume(save: Save | null) {
      clear();
      const mark = savedStamp(save); begun = session();
      if (mark && (!begun || begun.owns(mark))) stamp = mark;
    },
    save<T>(save: Save, game: Game, timedOut: boolean, write: (save: Save) => T): T {
      take();
      const done = stamp && stampSave(save, stamp, game, timedOut, !!save.retry), written = write(save);
      if (done) { const now = session(); void (now?.owns(done) ? now : begun)?.finish(done, game); }
      return written;
    },
  };
}
