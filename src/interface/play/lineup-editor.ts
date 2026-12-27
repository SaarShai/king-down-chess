/** A local preview only. The caller accepts editor.draft or discards the editor. */
import { seatIndex, swapOrder } from '../../plugin/screens/seat-model';
import { orderError, quickOrder, SET_LINEUPS, type BotLineup } from './lineups';
import { canChooseLineup, withLineup, type NewGameDraft } from './new-game';
import type { Seats } from './setup-rules';

export function openLineups({ draft, friend }: Pick<Seats, 'draft' | 'friend'>, first: boolean, rng = Math.random) {
  if (first || friend || draft.fen || draft.moves || !quickOrder(draft.back) || draft.game.history.length || !canChooseLineup(draft.options)) return;
  // A teaching offer can show the previous army while preserving a different preference for later.
  if (draft.options.lineup && draft.options.lineup.order !== draft.back) return;
  return new LineupEditor(draft, rng);
}

class LineupEditor {
  private readonly history: NewGameDraft[] = [];
  constructor(private current: NewGameDraft, private readonly rng: () => number) {}
  get draft() { return this.current; }
  private get index() {
    const saved = this.current.options.lineup;
    return !saved || saved.fromRandom ? -1 : SET_LINEUPS.findIndex(item => item.order === saved.base);
  }
  get name() {
    const saved = this.current.options.lineup;
    return !saved ? 'Random' : saved.order === saved.base ? SET_LINEUPS[this.index].name : 'Your lineup';
  }

  private choose(choice?: BotLineup) {
    const next = withLineup(this.current, choice, this.rng);
    this.history.push(this.current);
    this.current = next;
  }
  back() { this.current = this.history.pop() ?? this.current; }
  random() { this.choose(); }
  step(direction: -1 | 1) {
    const i = this.index, count = SET_LINEUPS.length;
    const { order } = SET_LINEUPS[i < 0 ? direction === 1 ? 0 : count - 1 : (i + direction + count) % count];
    this.choose({ base: order, order });
  }

  /** Engine squares, also when Black is at the bottom. An illegal swap never enters history. */
  swap(from: number, to: number): string | null {
    const { back, options, player } = this.current;
    const a = seatIndex(player, from), b = seatIndex(player, to);
    if (a === null || b === null) return 'Choose two pieces in your lineup.';
    const order = swapOrder(back, a, b);
    if (order === back) return null;
    const base = options.lineup?.base ?? back;
    const error = orderError(base, order);
    if (error) return error;
    this.choose(this.index < 0 ? { base, order, fromRandom: true } : { base, order });
    return null;
  }
}
