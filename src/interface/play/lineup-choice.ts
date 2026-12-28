/** The choice of lineup before the first move of a Bot match. The sword draws the name on its
 * parchment. The plain scroll uses the same controls and the same editor. It needs their
 * styles even before the sword scenery has loaded, such as on a first offline match. */
import '../../render/lands/lineup.css';
import { swordAsked } from '../../render/lands/bar-asked';
import { FIRST_DEAL } from '../../first-deal';
import { openLineups, type LineupEditor } from './lineup-editor';
import { openLineupList } from './lineup-list';
import { setSaveButton } from './lineup-button';
import type { NewGameDraft } from './new-game';
import type { Kind } from './lineup-way';

export type Press = '' | 'back' | 'next' | 'shuffle';
export interface LineupChoice {
  readonly element: HTMLElement;
  readonly name: string;
  readonly candidate: LineupEditor['candidate'];
  refresh(): void;
  /** The strip stands on the scroll, or the scroll has something else to say. */
  show(on: boolean, picked?: number): void;
  swap(from: number, to: number): string | null;
}

export function lineupChoice(match: NewGameDraft, changed: (match: NewGameDraft, kind: Kind) => void,
  layer?: { show(dialog: HTMLDialogElement, source: HTMLElement): void; close(): void }): LineupChoice | undefined {
  if (!swordAsked()) return;
  // A rematch or a resumed position can have another lineup than the next match.
  const { lineup, ...options } = match.options, kept = lineup?.order === match.back;
  const editor = openLineups({ draft: kept ? match : { ...match, options }, friend: false }, !kept && match.back === FIRST_DEAL);
  if (!editor) return;
  const element = document.createElement('div'), name = document.createElement('button'), heard = document.createElement('span');
  element.className = 'lineup-strip'; element.hidden = true; element.setAttribute('role', 'group'); element.ariaLabel = 'Lineup';
  name.type = 'button'; name.setAttribute('aria-haspopup', 'dialog');
  name.className = 'lineup-name'; heard.className = 'kd-sr'; heard.setAttribute('role', 'status');
  let down: Press = '', held: number | undefined, error = '', timer: ReturnType<typeof setTimeout> | undefined;
  const save = document.createElement('button');
  save.type = 'button'; save.className = 'lineup-save';
  const draw = () => {
    const label = error || editor.name;
    if (name.textContent !== label) name.textContent = label;
    name.ariaLabel = `Lineups, ${editor.name}`;
    setSaveButton(save, editor);
    element.dataset.lineup = JSON.stringify([label, down, held, !error && !save.hidden ? editor.saved : null]);
  };
  save.addEventListener('click', async () => {
    const order = editor.draft.back;
    const issue = await editor.toggle();
    if (order !== editor.draft.back) return;
    heard.textContent = issue || (editor.saved ? `${editor.name} saved` : 'Lineup removed');
    error = issue;
    clearTimeout(timer);
    if (issue) timer = setTimeout(() => { error = ''; draw(); }, 2500);
    draw();
  });
  const act = (kind: Kind, run: () => void) => {
    const before = editor.draft;
    error = ''; heard.textContent = ''; run(); draw();
    if (editor.draft !== before) changed(editor.draft, kind);
  };
  name.addEventListener('click', () => {
    openLineupList(editor.candidate, () => { editor.refresh(); draw(); }, {
      order: editor.draft.back, show: layer && (dialog => layer.show(dialog, name)), close: layer?.close,
      load: order => { if (element.isConnected && !element.hidden) act('step', () => editor.select(order)); },
    });
  });
  const press = (what: Press) => { down = what; draw(); };
  const button = (what: Press, label: string, run: () => void) => {
    const made = document.createElement('button'); made.type = 'button'; made.className = `lineup-${what}`; made.ariaLabel = label; made.addEventListener('click', run);
    made.addEventListener('pointerdown', () => press(what)); for (const end of ['pointerup', 'pointercancel', 'pointerleave']) made.addEventListener(end, () => press('')); return made;
  };
  element.append(button('back', 'Previous lineup', () => act('step', () => editor.step(-1))), name, save,
    button('next', 'Next lineup', () => act('step', () => editor.step(1))), button('shuffle', 'Shuffle', () => act('shuffle', () => editor.random())), heard);
  draw();
  return {
    element, get name() { return editor.name; }, get candidate() { return editor.candidate; },
    refresh() { editor.refresh(); draw(); },
    show(on, picked) {
      held = picked; draw();
      element.toggleAttribute('data-open', on); element.parentElement?.toggleAttribute('data-choosing', on);
      element.hidden = !on;
    },
    swap(from, to) { let error: string | null = null; act('swap', () => { error = editor.swap(from, to); }); return error; },
  };
}
