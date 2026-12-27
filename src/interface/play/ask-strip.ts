/** A question with two to four other answers than "Capture or push?" on the scroll of the sword (render/lands/answers.ts draws it). It belongs to that trial (`&bar=sword`).
 * The answers are the buttons that the match has made already: these press them. The old buttons stay in the reading area for every page without the sword. */
export function askStrip(prompt: string, answers: readonly HTMLButtonElement[], close: HTMLButtonElement): HTMLElement | undefined {
  if (answers.length < 2 || answers.length > 4) return undefined;
  const element = document.createElement('div'); element.className = 'ask-strip'; element.setAttribute('role', 'group'); element.ariaLabel = prompt;
  const button = (kind: string, label: string, of: HTMLButtonElement) => { const made = document.createElement('button'); made.type = 'button'; made.className = kind; made.ariaLabel = label; made.addEventListener('click', () => of.click()); return made; };
  element.append(...answers.map(answer => button('ask-answer', answer.textContent!.trim(), answer)), button('ask-cancel', 'Cancel', close));
  return element;
}
