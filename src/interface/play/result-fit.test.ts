import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it } from 'vitest';

const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8'), body = parseSync('main.ts', main).program.body;
const source = (name: string) => { const node = body.find(node => node.type === 'FunctionDeclaration' && node.id?.name === name)!; return main.slice(node.start, node.end); };

it('either seat can open friend setup from the result when a direct rematch is closed', () => {
  const press = runInNewContext(transformSync('main.ts', source('resultNewGame')).code + '\nresultNewGame', {
    text: { newGame: 'New match' },
    button: (label: string, props: object) => ({ label, ...props, classList: { add() {} }, setAttribute() {} }),
    openNewGame: (_: unknown, options: object) => options,
  });
  for (const seat of [0, 1]) {
    const view = { kind: 'friend', seat, status: 'finished', rematch_allowed: false };
    const again = press({ view, rematch: 'closed' });
    expect(again.onPress()).toEqual({ fromResult: true, opponent: 'person' });
    expect(again).toMatchObject({ label: 'Play a friend', kind: 'main' });
    expect(press({ view: { ...view, rematch_allowed: true }, rematch: 'none' }).kind).not.toBe('main');
  }
});

it.each([true, false])('keeps the pressed friend action when the website answers %s', async on => {
  let focused = true, blur: (() => void) | undefined;
  const calls: string[] = [];
  const make = runInNewContext(transformSync('main.ts', [source('whenResultFree'), source('resultNewGame')].join('\n')).code + '\nresultNewGame', {
    button: (label: string, props: object) => ({
      label, ...props, dataset: {}, isConnected: true, setAttribute() {},
      matches: (selector: string) => selector === ':focus' && focused,
      addEventListener: (type: string, run: () => void) => { if (type === 'blur') blur = run; },
    }),
    openNewGame: (_: unknown, options: { opponent: string }) => calls.push(options.opponent),
    challengeFriend: () => calls.push('challenge'),
  });
  const state = { view: { kind: 'friend' }, rematch: 'closed' };
  const answer = Promise.resolve(on), action = make(state, false, answer);
  await answer;
  expect(action).toMatchObject({ label: 'Play a friend', kind: 'main' });
  action.onPress();
  expect(calls).toEqual(['person']);
  focused = false; blur?.();
  action.onPress();
  expect(calls).toEqual(['person', on ? 'challenge' : 'person']);
  expect(make(state, on)).toMatchObject({ label: 'Play a friend', kind: 'main' });
});

it('keeps a touch that starts before focus through the click, or releases it on cancellation', () => {
  const events = new EventTarget(), tasks: (() => void)[] = [];
  const window = Object.assign(events, { setTimeout: (run: () => void) => tasks.push(run) });
  const guard = runInNewContext(transformSync('main.ts', source('whenResultFree')).code + '\nwhenResultFree', { window, AbortController });
  const pointer = (name: string) => Object.assign(new Event(name), { isPrimary: true, button: 0, pointerId: 7 });
  for (const end of ['pointerup', 'pointercancel']) {
    const button = Object.assign(new EventTarget(), { isConnected: true, matches: () => false });
    const update = guard(button);
    let label = 'Look back';
    button.dispatchEvent(pointer('pointerdown'));
    update(() => { label = 'Show my mistake'; });
    events.dispatchEvent(pointer(end));
    expect(label).toBe('Look back');
    tasks.shift()!();
    expect(label).toBe('Show my mistake');
  }
});

/** fitResult on a stub card: the action row moves up `step` px for each part that the fit takes away. */
function fit({ detailBottom, cardBottom, padding, rowBottom, step = 30, line = false, tight = 0, printTop }: { detailBottom: number; cardBottom: number | null; padding: number; rowBottom: number; step?: number; line?: boolean; tight?: number; printTop?: number }) {
  const card = { dataset: { fit: '' } as Record<string, string>,
    // A card with no fixed height grows with its row.
    getBoundingClientRect: () => ({ bottom: cardBottom ?? row.getBoundingClientRect().bottom + padding }),
    querySelector: (selector: string) => selector === '.play-result-actions' ? row : selector === '.play-result-whatif' && line ? {}
      : selector === '.crown-print' && printTop !== undefined ? { getBoundingClientRect: () => ({ top: printTop }) } : null };
  const row = { getBoundingClientRect: () => ({ bottom: rowBottom - step * card.dataset.fit.trim().split(' ').filter(Boolean).length - ('tight' in card.dataset ? tight : 0) }) };
  const detail = { querySelector: () => card, getBoundingClientRect: () => ({ top: 500, bottom: detailBottom }) };
  const scope: Record<string, unknown> = { detail, onlineActive: false, reading: 'result', getComputedStyle: () => ({ paddingBottom: `${padding}px` }) };
  runInNewContext(transformSync('main.ts', source('fitResult')).code, scope);
  (scope.fitResult as () => void)();
  return card.dataset.fit.trim();
}

it('a card of fixed height (the paper skin) keeps its actions above its bottom padding: the figures go before the score', () => {
  // 390 × 844: the row ends on the detail edge, 18 px below the inner edge of the card (822 - 12).
  expect(fit({ detailBottom: 828, cardBottom: 822, padding: 12, rowBottom: 828 })).toBe('figures');
  // A row that already clears the padding keeps every part.
  expect(fit({ detailBottom: 828, cardBottom: 822, padding: 12, rowBottom: 810 })).toBe('');
  // The parts go in order, and the fit stops after the numbers.
  expect(fit({ detailBottom: 828, cardBottom: 822, padding: 12, rowBottom: 900 })).toBe('figures seal numbers');
});

it('a card that grows with its row (the classic skin) still fits to the reader edge', () => {
  expect(fit({ detailBottom: 661, cardBottom: null, padding: 4, rowBottom: 655 })).toBe('');
  expect(fit({ detailBottom: 661, cardBottom: null, padding: 4, rowBottom: 700 })).toBe('figures seal');
});

it('the What If line goes first: the card without it is the card as it was', () => {
  // The same reader as above with the optional line, which the fit counts as one more part.
  expect(fit({ detailBottom: 828, cardBottom: 822, padding: 12, rowBottom: 840, line: true })).toBe('whatif');
  expect(fit({ detailBottom: 828, cardBottom: 822, padding: 12, rowBottom: 858, line: true })).toBe('whatif figures');
  expect(fit({ detailBottom: 828, cardBottom: 822, padding: 12, rowBottom: 810, line: true })).toBe('');
  expect(fit({ detailBottom: 828, cardBottom: 822, padding: 12, rowBottom: 930, line: true })).toBe('whatif figures seal numbers');
});

it('keeps the totals when the smaller crest is enough for them', () => {
  const short = { detailBottom: 828, cardBottom: 822, padding: 12, rowBottom: 900 };
  expect(fit({ ...short, tight: 40 })).toBe('figures seal');
  // The Share picture would pass the top of the reader: the totals go.
  expect(fit({ ...short, tight: 40, printTop: 490 })).toBe('figures seal numbers');
  // Not enough: the totals go, as before.
  expect(fit({ ...short, tight: 10 })).toBe('figures seal numbers');
});

it('gives up the reason last, for the plain words, and brings it back when there is room', () => {
  const cause = { textContent: '', dataset: { full: 'You resigned. The Archer shot your Queen on move 17.', plain: 'You resigned.' } };
  let bottom = 640;
  const row = { getBoundingClientRect: () => ({ bottom: 650 - (cause.textContent === cause.dataset.plain ? 20 : 0) }) };
  const card = { dataset: { fit: '' }, getBoundingClientRect: () => ({ bottom }),
    querySelector: (selector: string) => selector === '.play-result-actions' ? row : selector === '.play-result-cause[data-plain]' ? cause : null };
  const scope: Record<string, unknown> = { detail: { querySelector: () => card, getBoundingClientRect: () => ({ bottom }) }, onlineActive: false, reading: 'result', getComputedStyle: () => ({ paddingBottom: '0px' }) };
  runInNewContext(transformSync('main.ts', source('fitResult')).code, scope);
  (scope.fitResult as () => void)();
  expect([cause.textContent, card.dataset.fit]).toEqual(['You resigned.', ' figures seal numbers']);
  bottom = 700;
  (scope.fitResult as () => void)();
  expect([cause.textContent, card.dataset.fit]).toEqual([cause.dataset.full, '']);
});

it('the line of a rematch stands behind the reason when the buttons have no room, and has its own row again when they do', () => {
  const cause = { textContent: 'You resigned.', dataset: { full: 'You resigned. The Archer shot your Queen on move 17.', plain: 'You resigned.' } as Record<string, string> };
  const offer = { hidden: false, dataset: { short: 'Ada offers a rematch.' } };
  let bottom = 640;
  const row = { getBoundingClientRect: () => ({ bottom: 680 - (cause.textContent === cause.dataset.full ? 0 : 20) - (offer.hidden ? 20 : 0) }) };
  const card = { dataset: { fit: '' }, getBoundingClientRect: () => ({ bottom }),
    querySelector: (selector: string) => ({ '.play-result-actions': row, '.play-result-cause': cause, '.play-result-cause[data-plain]': cause, '.play-result-facts[data-short]': offer }[selector] ?? null) };
  const scope: Record<string, unknown> = { detail: { querySelector: () => card, getBoundingClientRect: () => ({ bottom }) }, onlineActive: false, reading: 'result', getComputedStyle: () => ({ paddingBottom: '0px' }) };
  runInNewContext(transformSync('main.ts', source('fitResult')).code, scope);
  const run = () => { (scope.fitResult as () => void)(); return [cause.textContent, offer.hidden]; };
  expect(run()).toEqual(['You resigned. Ada offers a rematch.', true]);
  // The second look starts from the whole words, never from the joined line.
  expect(run()).toEqual(['You resigned. Ada offers a rematch.', true]);
  bottom = 700;
  expect(run()).toEqual([cause.dataset.full, false]);
});

it('the series score gives its row to the reason before the reason loses its words (320 px with large text)', () => {
  const cause = { textContent: '', dataset: { full: 'Your Beast gave checkmate on move 6.', plain: 'Checkmate.' } };
  let bottom = 640;
  const card = { dataset: { fit: '' }, getBoundingClientRect: () => ({ bottom }),
    querySelector: (selector: string) => selector === '.play-result-actions' ? row : selector === '.play-result-cause[data-plain]' ? cause : selector === '.rival-score' ? {} : null };
  // The hidden score saves 20 px, the plain words another 20 px.
  const row = { getBoundingClientRect: () => ({ bottom: 650 - (card.dataset.fit.includes('score') ? 20 : 0) - (cause.textContent === cause.dataset.plain ? 20 : 0) }) };
  const scope: Record<string, unknown> = { detail: { querySelector: () => card, getBoundingClientRect: () => ({ bottom }) }, onlineActive: false, reading: 'result', getComputedStyle: () => ({ paddingBottom: '0px' }) };
  runInNewContext(transformSync('main.ts', source('fitResult')).code, scope);
  (scope.fitResult as () => void)();
  expect([cause.textContent, card.dataset.fit]).toEqual([cause.dataset.full, ' figures seal numbers score']);
  // Not enough room even without the score: the score stays, and the plain words stand alone, as before.
  bottom = 625;
  (scope.fitResult as () => void)();
  expect([cause.textContent, card.dataset.fit]).toEqual(['Checkmate.', ' figures seal numbers']);
});
