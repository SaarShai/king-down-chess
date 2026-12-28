/** The painter knows how many full targets fit after a resize. Keep the focused answer on the page. */
const pagers = new WeakMap<HTMLElement, (pair: boolean) => void>();
export function fitAnswerPage(strip: HTMLElement, pair: boolean): void { pagers.get(strip)?.(pair); }

/** The scroll forwards each answer to its original match button. The plain reader remains
 * available without the sword. Long lists turn like the rails in the Guide. */
export function askStrip(prompt: string, answers: readonly HTMLButtonElement[], close: HTMLButtonElement): HTMLElement | undefined {
  if (answers.length < 2) return undefined;
  const element = document.createElement('div'); element.className = 'ask-strip'; element.setAttribute('role', 'group'); element.ariaLabel = prompt;
  const button = (kind: string, label: string, press: () => void) => {
    const made = document.createElement('button'); made.type = 'button'; made.className = kind; made.ariaLabel = label;
    made.addEventListener('click', () => { if (!made.hidden && made.ariaDisabled !== 'true') press(); });
    return made;
  };
  const choices = answers.map(answer => button('ask-answer', answer.textContent!.trim(), () => answer.click()));
  element.append(...choices);
  // A second row would share a single finger's height above the cards.
  const short = choices.every(choice => choice.ariaLabel!.length <= 8);
  if (answers.length >= 4 || answers.length === 3 && !short) {
    let first = 0, count = short ? 2 : 1;
    const previous = button('ask-previous', 'Previous choices', () => show(first - count));
    const next = button('ask-next', 'Next choices', () => show(first + count));
    const show = (start: number) => {
      first = start;
      previous.ariaDisabled = String(first === 0);
      next.ariaDisabled = String(first + count >= choices.length);
      choices.forEach((choice, i) => { choice.hidden = i < first || i >= first + count; });
      element.dataset.answer = String(first);
    };
    if (short) pagers.set(element, pair => {
      const size = pair ? 2 : 1;
      if (size === count) return;
      const focused = choices.findIndex(choice => choice === document.activeElement);
      count = size;
      show(Math.floor((focused < 0 ? first : focused) / count) * count);
    });
    element.setAttribute('aria-live', 'polite');
    element.append(previous, next);
    show(0);
  }
  element.append(button('ask-cancel', 'Cancel', () => close.click()));
  return element;
}
