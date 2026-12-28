import type { IdeaKind } from '../../../ideas/feature';
import { emptyPlace } from './place';
import { ideaForm, ideaTitle } from './scroll';

/** The small and landscape layouts keep the same form, in the current sheet.
 * Restore the actual list nodes, including their handlers and scroll positions. */
export function ideaButton(kind: IdeaKind, host: HTMLElement): HTMLButtonElement {
  const button = document.createElement('button'), label = document.createElement('strong');
  button.type = 'button';
  button.className = 'idea-entry';
  label.textContent = ideaTitle(kind);
  if (kind !== 'feedback') {
    const { key, paint } = emptyPlace(kind, true, false, () => button.click());
    const canvas = document.createElement('canvas');
    canvas.width = key.at[2];
    canvas.height = key.at[3];
    canvas.ariaHidden = 'true';
    const pen = canvas.getContext('2d')!;
    pen.translate(-key.at[0], -key.at[1]);
    paint(pen, '');
    button.append(canvas);
  }
  button.append(label);
  button.addEventListener('click', () => {
    const old = [...host.childNodes], panel = document.createElement('section'), back = document.createElement('button');
    panel.className = 'idea-panel';
    back.type = 'button';
    back.textContent = 'Back';
    back.addEventListener('click', () => { host.replaceChildren(...old); button.focus({ preventScroll: true }); });
    panel.append(back, ideaForm(kind));
    host.replaceChildren(panel);
    back.focus({ preventScroll: true });
  });
  return button;
}
