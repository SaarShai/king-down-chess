/** The scroll forwards each answer to its original match button. The plain reader remains
 * available without the sword. Long lists turn like the rails in the Guide. */
export function askStrip(prompt: string, answers: readonly HTMLButtonElement[], close: HTMLButtonElement): HTMLElement | undefined {
  if (answers.length < 2) return undefined;
  const element = document.createElement('div'); element.className = 'ask-strip'; element.setAttribute('role', 'group'); element.ariaLabel = prompt;
  const button = (kind: string, label: string, press: () => void) => {
    const made = document.createElement('button'); made.type = 'button'; made.className = kind; made.ariaLabel = label;
    made.addEventListener('click', () => { if (made.ariaDisabled !== 'true') press(); });
    return made;
  };
  const choices = answers.map(answer => button('ask-answer', answer.textContent!.trim(), () => answer.click()));
  element.append(...choices);
  if (answers.length > 4) {
    // Two short names fit even on the phone above a hand. Longer routes use the whole line.
    const count = choices.every(choice => choice.ariaLabel!.length <= 8) ? 2 : 1;
    let first = 0;
    const previous = button('ask-previous', 'Previous choices', () => show(first - count));
    const next = button('ask-next', 'Next choices', () => show(first + count));
    const show = (start: number) => {
      first = start;
      previous.ariaDisabled = String(first === 0);
      next.ariaDisabled = String(first + count >= choices.length);
      choices.forEach((choice, i) => { choice.hidden = i < first || i >= first + count; });
      element.dataset.answer = String(first);
    };
    element.setAttribute('aria-live', 'polite');
    element.append(previous, next);
    show(0);
  }
  element.append(button('ask-cancel', 'Cancel', () => close.click()));
  return element;
}
