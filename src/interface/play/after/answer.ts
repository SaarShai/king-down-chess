
export interface AnswerHost {
  game: HTMLElement; /** How many turns the answer has. */ all: number;
  words: { title: string; back: string; on: string; again: string };
  /** Puts the board as it stands after so many turns, and tells a listener. */
  show(turn: number): void;
  /** "Try again": the board of the puzzle comes back. */
  close(): void;
}
export function answerPage({ game, all, words, show, close }: AnswerHost): () => void {
  const root = document.createElement('section'), slide = document.createElement('input'), made = (css: string, name: string) => { const button = document.createElement('button'); button.type = 'button'; button.className = `daily-answer-${css}`; button.textContent = name; return button; };
  const less = made('less', words.back), more = made('more', words.on), again = made('again', words.again), held = document.activeElement as HTMLElement | null; let at = all;
  root.className = 'daily-answer'; root.ariaLabel = words.title; slide.className = 'daily-answer-slide'; slide.ariaLabel = words.title; Object.assign(slide, { type: 'range', min: '0', max: String(all), step: '1' });
  root.append(slide, less, more, again);
  const seek = (next: number) => { at = Math.max(0, Math.min(all, next)); slide.value = String(at); less.ariaDisabled = String(!at); more.ariaDisabled = String(at === all); root.dataset.answer = `${at}/${all}`; show(at); };
  slide.addEventListener('input', () => seek(slide.valueAsNumber)); less.addEventListener('click', () => { if (at) seek(at - 1); }); more.addEventListener('click', () => { if (at < all) seek(at + 1); });
  // The board only shows the moves now: nothing on it can be pressed.
  const rest = [...game.children].filter((part): part is HTMLElement => part instanceof HTMLElement && !part.inert && !part.matches('.play-opp, canvas, dialog')); for (const part of rest) part.inert = true;
  const shut = () => { if (!root.isConnected) return; root.remove(); for (const part of rest) part.inert = false; close(); held?.focus?.({ preventScroll: true }); };
  again.addEventListener('click', shut); game.append(root); seek(all); if (held && held !== document.body && !held.matches('.play-square')) again.focus({ preventScroll: true }); return shut;
}
