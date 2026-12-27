/** A local preview only. The caller accepts editor.draft or discards the editor. */
import { isRetry } from '../../screen/save';
import { seatIndex, swapOrder } from '../../plugin/screens/seat-model';
import { orderError, quickOrder, SET_LINEUPS, type BotLineup } from './lineups';
import { editLineups, isSet, keptLineups, lineupName } from './kept-lineups';
import { canChooseLineup, changeDraft, withLineup, type NewGameDraft } from './new-game';
import type { Seats } from './setup-rules';

export function openLineups({ draft, friend }: Pick<Seats, 'draft' | 'friend'>, first: boolean, rng = Math.random) {
  if (first || friend || draft.fen || draft.moves || !quickOrder(draft.back) || draft.game.history.length || isRetry(draft.game.history) || !canChooseLineup(draft.options)) return;
  // A teaching offer can show the previous army while preserving a different preference for later.
  if (draft.options.lineup && draft.options.lineup.order !== draft.back) return;
  return new LineupEditor(draft, rng);
}

export class LineupEditor {
  private book = keptLineups();
  refresh() { this.book = keptLineups(); }
  private get row() { return this.book.rows.find(row => row.choice.order === this.current.back); }
  get candidate(): BotLineup | undefined {
    const { back, options, shuffled } = this.current;
    if (isSet(back)) return;
    return options.lineup ?? (shuffled ? { base: back, order: back, fromRandom: true } : this.row?.choice);
  }
  get saved() { return !!this.row; }
  async toggle(): Promise<string> {
    const choice = this.candidate;
    if (!choice) return '';
    const error = await editLineups(this.saved ? { kind: 'remove', order: choice.order } : { kind: 'save', choice });
    this.refresh();
    return error;
  }
  private readonly history: NewGameDraft[] = [];
  constructor(private current: NewGameDraft, private readonly rng: () => number) {}
  get draft() { return this.current; }
  private get index() {
    const saved = this.current.options.lineup;
    return !saved || saved.fromRandom ? -1 : SET_LINEUPS.findIndex(item => item.order === saved.base);
  }
  get name() {
    if (this.row) return lineupName(this.row, this.book.rows.length);
    const saved = this.current.options.lineup;
    return !saved ? 'Random' : this.index >= 0 && saved.order === saved.base ? SET_LINEUPS[this.index].name : 'Your lineup';
  }

  private choose(choice?: BotLineup) {
    const next = withLineup(this.current, choice, this.rng);
    this.history.push(this.current);
    this.current = next;
  }
  back() { this.current = this.history.pop() ?? this.current; }
  random() { this.choose(); }
  step(direction: -1 | 1) {
    this.refresh();
    const { rows } = this.book, count = rows.length + SET_LINEUPS.length;
    const i = this.row ? rows.indexOf(this.row) : this.index < 0 ? -1 : rows.length + this.index;
    const at = i < 0 ? direction === 1 ? 0 : count - 1 : (i + direction + count) % count;
    this.select(rows[at]?.choice.order ?? SET_LINEUPS[at - rows.length].order);
  }
  /** Resolve a row again when the player selects it. Another tab may have removed it. */
  select(order: string) {
    this.refresh();
    if (order === this.current.back) return;
    const choice = this.book.rows.find(row => row.choice.order === order)?.choice;
    if (choice) {
      this.history.push(this.current);
      this.current = changeDraft(this.current, { options: { ...this.current.options, lineup: choice } }, this.rng);
    } else if (isSet(order)) this.choose({ base: order, order });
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
