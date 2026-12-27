/** The choice of the lineup before the first move of a match against the Bot. It lives on the scroll of the sword (render/lands/lineup.ts draws it), so it is a part of that trial (`&bar=sword`).
 * lineup-editor.ts knows the lineups and the rules; main.ts puts a new row on the table. */
import { swordAsked } from '../../render/lands/bar-asked';
import { FIRST_DEAL } from '../../first-deal';
import { openLineups } from './lineup-editor';
import type { NewGameDraft } from './new-game';
import type { Kind } from './lineup-way';

export type Press = '' | 'back' | 'next' | 'shuffle';
export interface LineupChoice {
  /** The three buttons. They stay hidden until the scroll gives them a place. */
  readonly element: HTMLElement;
  readonly name: string;
  /** The strip stands on the scroll, or the scroll has something else to say. `picked` is the piece of your first row that you hold. */
  show(on: boolean, picked?: number): void;
  /** Two pieces of your first row change places. The reason, when they may not. */
  swap(from: number, to: number): string | null;
}
/** The choice for this match, or nothing: without the trial, in the first full match (its lineup is the one that Home has just taught), and with a pool of your own. `changed` gets the match with the new row. */
export function lineupChoice(match: NewGameDraft, changed: (match: NewGameDraft, kind: Kind) => void): LineupChoice | undefined {
  if (!swordAsked()) return;
  // A match can have another row than the one that you chose for your next matches: a rematch, or a match from before that choice.
  const { lineup, ...options } = match.options, kept = lineup?.order === match.back;
  const editor = openLineups({ draft: kept ? match : { ...match, options }, friend: false }, !kept && match.back === FIRST_DEAL); if (!editor) return;
  const element = document.createElement('div'), name = document.createElement('strong'); element.className = 'lineup-strip'; element.hidden = true; element.setAttribute('role', 'group'); element.ariaLabel = 'Lineup'; name.className = 'lineup-name';
  let down: Press = '', held: number | undefined; const draw = () => { name.textContent = editor.name; element.dataset.lineup = JSON.stringify([editor.name, down, held]); }, press = (what: Press) => { down = what; draw(); };
  const act = (kind: Kind, run: () => void) => { const before = editor.draft; run(); draw(); if (editor.draft !== before) changed(editor.draft, kind); };
  const button = (what: Press, label: string, run: () => void) => {
    const made = document.createElement('button'); made.type = 'button'; made.className = `lineup-${what}`; made.ariaLabel = label; made.addEventListener('click', run);
    made.addEventListener('pointerdown', () => press(what)); for (const end of ['pointerup', 'pointercancel', 'pointerleave']) made.addEventListener(end, () => press('')); return made;
  };
  element.append(button('back', 'Previous lineup', () => act('step', () => editor.step(-1))), name, button('next', 'Next lineup', () => act('step', () => editor.step(1))), button('shuffle', 'Shuffle', () => act('shuffle', () => editor.random()))); draw();
  return {
    element, get name() { return editor.name; },
    show(on, picked) { held = picked; draw(); element.toggleAttribute('data-open', on); element.parentElement?.toggleAttribute('data-choosing', on); if (!on) element.hidden = true; },
    swap(from, to) { let error: string | null = null; act('swap', () => { error = editor.swap(from, to); }); return error; },
  };
}
