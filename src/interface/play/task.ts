import { lessonWords } from '../lesson-words';
/**
 * The paper of a puzzle. It lies where your scroll lies in a match, and it says what to do from the first look to the
 * solution: the goal in large words, one line below it, and in an exercise a small drawing. The rival's side has the
 * steps of the run in the place of his last move. The parts have the same names as the scrolls of a match (scroll.ts).
 */
import './oak/task.css';

export interface Task {
  goal: string; line?: string;
  /** What to press now (an exercise), or what a thin paper has no room for: the place of the words says it. */
  ask?: string; more?: string;
  /** The piece, king or card that the puzzle is about. */ picture?: string;
  /** The line is the last answer of the rival: it can be seen again. */ replay?: boolean;
}

const COUNT: Readonly<Record<string, number>> = { one: 1, two: 2, three: 3 };
const MATE = /^(?:Now )?(?:force )?mate (?:with)?in (\d+|one|two|three)(?: turns?)?\.\s*/i;

/** A prompt in two parts: "Mate in 1. The Ogre can push a Guard." is "Checkmate in 1" and the sentence after it. */
export function readTask(prompt: string): Task {
  const mate = prompt.match(MATE);
  if (mate) return { goal: `Checkmate in ${COUNT[mate[1].toLowerCase()] ?? mate[1]}`, line: prompt.slice(mate[0].length) };
  const late = prompt.match(/^(.+) and mate in (\d+)\.$/i); // "Your King is in check. Block it and mate in 1."
  if (late) return { goal: `Checkmate in ${late[2]}`, line: `${late[1]}.` };
  const end = prompt.search(/[.?!]\s/) + 1;
  const goal = end ? prompt.slice(0, end) : prompt;
  return { goal: goal.replace(/\.$/, ''), line: end ? prompt.slice(end).trim() : '' };
}

/** A long text gets smaller letters (1), then the whole paper without the picture (2), there in smaller letters too (3 to 5).
 * Above a drawing the letters get smaller, then the drawing.
 * The Pixel look changes the letters in a microtask after each step, so the paper is measured in the one after it.
 * Letters of a size that is new on this page load while the paper is measured, and can be wider: then it is measured again. */
export function fitPaper(paper: Element | null) {
  if (!(paper instanceof HTMLElement) || !paper.matches('.task-paper')) return;
  const words = paper.querySelector<HTMLElement>('.task-words')!, screen = paper.parentElement;
  const drawing = screen?.querySelector<HTMLElement>(':scope > .first-chain:not(.finish-cast)'), chain = drawing?.offsetHeight ? drawing : null, run = String(+(paper.dataset.run ?? 0) + 1);
  paper.dataset.run = run; paper.removeAttribute('data-fit');
  if (chain && screen!.hasAttribute('data-thin')) return; // one line: the drawing stands beside the words
  const steps = chain ? ['1', 'drawing'] : ['1', '2', '3', '4', '5'];
  const step = (at: number) => queueMicrotask(() => {
    if (paper.dataset.run !== run || !paper.isConnected) return;
    const end = chain ? chain.offsetTop - paper.offsetTop : paper.clientHeight - 4;
    const fits = words.offsetTop >= 1 && words.offsetTop + words.offsetHeight <= end;
    if (!fits) paper.dataset.fit = steps[at];
    if (!fits && steps[at + 1]) step(at + 1);
    else if (document.fonts?.status === 'loading') void document.fonts.ready.then(() => { if (paper.dataset.run === run && paper.isConnected) fitPaper(paper); });
  });
  step(0);
}

export function taskPaper(read: () => Task, replay?: () => void) {
  const part = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string) => { const made = document.createElement(tag); made.className = css; return made; };
  const root = part('section', 'task-paper'), goal = part('strong', 'task-goal'), line = part('p', 'task-line'), foe = part('div', 'task-run');
  const picture = part('img', 'task-picture'), words = part('div', 'task-words');
  root.setAttribute('aria-label', 'Your task');
  picture.alt = ''; picture.draggable = false; picture.hidden = true;
  const again = part('button', 'task-replay');
  again.type = 'button'; again.textContent = lessonWords.answer; again.hidden = true; again.addEventListener('click', () => replay?.());
  words.append(goal, line, again); root.append(picture, words);
  // On a phone the painted table with cards takes its height, and the letters their look, after the first measure: then the paper is measured again, so that no word is cut.
  const size = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => { if (root.parentElement?.dataset.table === 'hand-585x1266') fitPaper(root); });
  size?.observe(root); size?.observe(words);
  let last = '';
  return {
    element: root, foe,
    update() {
      const task = read();
      if (goal.textContent !== task.goal) goal.textContent = task.goal;
      if (line.textContent !== (task.line ?? '')) line.textContent = task.line ?? '';
      if ((picture.getAttribute('src') ?? '') !== (task.picture ?? '')) { picture.src = task.picture ?? ''; picture.toggleAttribute('data-card', /\bcards?[-/]/.test(task.picture ?? '')); }
      picture.hidden = !task.picture; again.hidden = !task.replay;
      root.toggleAttribute('data-long', task.goal.length > 24);
      const { form, state, trap, thin } = root.parentElement?.dataset ?? {}, now = [task.goal, task.line, form, state, trap, thin, innerWidth, innerHeight].join('|');
      if (now !== last) { last = now; fitPaper(root); }
    },
    open: false, looking: false,
    contains: (_target: Node) => false, stand(_stands: boolean) {}, close(_focus?: boolean) {}, fold() {}, present() {},
  };
}
