import type { LearnHost, mountLearn } from '../../learn/controller';
import type { TrapBoard } from '../../daily-puzzles/spring';
import { sealsEarned, SEAL_COUNT } from '../seals';
import { practice } from './practice';

/** Learn still owns its map, puzzle order, credits and exit. While its warm-up is
 * open, give End turn to that board and dispose it when the map changes pages. */
export function withPractice(mount: typeof mountLearn, replayReply: () => void, trap: () => TrapBoard | undefined) {
  return (host: LearnHost) => {
    let opening: ReturnType<typeof practice> | undefined;
    const book = mount({
      ...host,
      practice(back, replay, next, beast) {
        const earned = sealsEarned();
        const index = replay ?? (beast && earned === 1 ? 2 : earned % SEAL_COUNT);
        return {
          element: document.createElement('div'), update() {},
          focus() {
            opening = practice(index, { ...host, home: back, next: next ?? back, replay: replayReply, trap }, 'learn');
          },
          dispose() { opening?.leave(); opening = undefined; },
        };
      },
    });
    return {
      ...book,
      get exit() { return opening?.exit ?? book.exit; },
      task: () => opening ? opening.task() : book.task(),
      get sealCursor() { return opening?.sealCursor; },
      turnDone: (game: Parameters<typeof book.turnDone>[0]) => opening?.turnDone(game) ?? book.turnDone(game),
      sealLine: (...args: Parameters<NonNullable<typeof opening>['sealLine']>) => opening?.sealLine(...args),
    };
  };
}
