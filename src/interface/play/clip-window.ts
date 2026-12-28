/** The small window of the Guide: one clip and one line about one piece, king or card. The whole page stays one press away. */
import { button, closeX } from '../ui/kit.js';
import { loadPage } from './page-wait';
import { M, P } from '../../rules/engine';
import type { LearnSubject } from './learning';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', content = '') => { const node = document.createElement(tag); node.className = className; node.textContent = content; return node; };

/** A film speaks about the reader's own side ("your pieces", "your King"). A power or a Maester of the enemy, and a pawn
 *  in a match where March or Darkness changes pawns, open the page of the Guide: it names the side and has the right rule.
 *  So does the card March beside a King who has March: the Guide says that the card adds nothing. */
export const filmFits = (subject: LearnSubject, own: boolean, powers: readonly (string | undefined)[] = []): boolean =>
  subject.kind === 'piece' ? subject.type === P ? !powers.includes('March') && !powers.includes('Darkness') : own || subject.type !== M
    : subject.kind === 'card' ? subject.id !== 'March' || !powers.includes('March') : own;

/** Null without a clip, or when its code does not load: then the page of the Guide opens instead. */
export async function clipWindow(o: { entry: { id: string; name: string; deathTouchReach?: boolean }; line: string; still(): boolean; here(): boolean; onClose(): void; onGuide(): void }): Promise<HTMLDialogElement | null> {
  let box: HTMLElement | null = null;
  const line = el('p', 'clip-line', o.line);
  try {
    const { clipBox } = await loadPage('guide', () => import('../clips/lesson'), o.here);
    box = clipBox(o.entry, o.still, () => { box?.remove(); }, words => { line.textContent = words ?? o.line; });
  } catch { return null; }
  if (!box) return null;
  const dialog = el('dialog', 'kd-dialog clip-window'), head = el('header', 'clip-head'), title = el('h2', '', o.entry.name);
  title.id = 'clip-window-title'; title.tabIndex = -1; dialog.setAttribute('aria-labelledby', title.id);
  head.append(title, closeX('Close', o.onClose));
  const more = button('Full rules', { onPress: o.onGuide }); more.classList.add('clip-more');
  dialog.append(head, box, line, more);
  return dialog;
}
