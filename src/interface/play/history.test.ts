import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { historyGroups, historyPreview, moveTranscript, newLine, removedHistoryLine } from './history';
import { parseTranscript, replayTranscript } from '../../rules/transcript';
import { toFen } from '../../rules/setup';
import { gameLayout, historyPanelBox } from './layout';
import { sentence } from './texts';
import { hasPowerReply } from './reply-effect';
const game = new Game('RNBQKBNR', { kings: [null, null] });
const pos = game.pos, move = game.legal.find(m => m.from === 12 && m.to === 28)!;
const history = [{ pos, move }, { pos, move }, { pos: { ...pos, turn: 1 as const }, move }];
const groups = (steps: string[]) => historyGroups(history, steps, sentence, (n, side) => `${n}:${side}`, 'This turn');
it('round-trips Copy moves with the current FEN and a server result', () => {
  const played = new Game('RNBQKBNR', { kings: [null, null] });
  expect(played.playLan(['e2-e4', 'e7-e5'])).toBe(2);
  const data = parseTranscript(moveTranscript(played, null, { winner: 0, reason: 'timeout' }));
  expect(data.tags).toMatchObject({ CurrentFEN: toFen(played.pos), GameEnding: 'timeout', GameOutcome: '1-0' });
  expect(data.moves).toHaveLength(2);
  expect(toFen(replayTranscript(data).pos)).toBe(toFen(played.pos));
});
it('puts staged steps first and reverses actions within each completed turn', () => {
  const out = groups(['first', 'last']);
  expect(out.map(g => g.key)).toEqual(['draft', 't2', 't1']);
  expect(out[0].lines.map(l => l.line)).toEqual(['last', 'first']);
  expect(out[2].lines.map(l => l.key)).toEqual(['h1', 'h0']);
  expect(out.map(g => g.title)).toEqual(['This turn', '1:1', '1:0']);
});
it('finds the exact step removed by Undo in a turn with several steps', () => {
  expect(removedHistoryLine(groups(['first', 'last']), groups(['first']))).toEqual({key:'d1',line:'last'});
  expect(removedHistoryLine(groups(['first']), groups([]))).toEqual({key:'d0',line:'first'});
});
it('omits pass lines and empty completed turns', () => {
  expect(historyGroups([{pos,move:{...move,pass:true}}], [], sentence, () => '', '')).toEqual([]);
});

it('the closed scroll shows exactly the newest two records across turn boundaries', () => {
  expect(historyPreview(groups([])).map(l => l.key)).toEqual(['h2', 'h1']);
  expect(historyPreview(groups(['first', 'last'])).map(l => l.line)).toEqual(['last', 'first']);
  expect(historyPreview(groups(['staged'])).map(l => l.key)).toEqual(['d0', 'h2']);
  expect(historyPreview([])).toEqual([]);
  expect(historyPreview([{ key: 'one', title: '', lines: [{ key: 'h0', line: 'Only record' }] }])).toHaveLength(1);
});
it('Undo wipes only the removed record and keeps the next record in view', () => {
  const erased = { key: 'd1', line: 'removed' };
  expect(historyPreview(groups(['kept']), erased).map(l => l.line)).toEqual(['removed', 'kept']);
});
const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
const page = transformSync('main.ts', parseSync('main.ts', main).program.body
  .filter(node => node.type === 'FunctionDeclaration' && ['historyRows', 'renderHistory', 'openGameHistory', 'toggleScroll', 'closeFloating'].includes(node.id?.name ?? ''))
  .map(node => main.slice(node.start, node.end)).join('\n')).code;
afterEach(() => { vi.useRealTimers(); });
/** The play screen's real History drawing with stub nodes: `ink` holds each line that moves and its place in the 160 ms. */
function historyScreen({ reduce = false } = {}) {
  vi.useFakeTimers({ now: 0, toFake: ['performance'] });
  const ink: [string, number][] = [], colors = new Set<string>(), dialog: { body: unknown } = { body: null };
  const node = (className = '', words = '') => ({
    className, textContent: words, dataset: {} as Record<string, string>, hidden: false, tabIndex: 0, id: '',
    append() {}, replaceChildren() {}, setAttribute() {}, cloneNode() { return node(); }, querySelector: (): unknown => node(), contains: () => false, focus() {},
    animate: ([{ color }]: { color: string }[]) => { colors.add(color); const motion = { set currentTime(ms: number) { ink.push([words, ms]); } }; return motion; },
  });
  const game = { history: [] as string[] };
  const scope: Record<string, unknown> = {
    document: { querySelector: (selector: string) => selector === '.history-dialog .sheet-body' ? dialog.body : null, activeElement: null }, performance, historyStrip: node(), historyButton: node(), historyCompact: node(), scrollPanel: node(), scrollOpen: null,
    form: 'tall', game, player: 0, hasPowerReply, text: { history: 'History', noHistory: 'No moves.' }, el: (_: string, name: string, words: string) => node(name, words), line: node, icon: node, closeX: node, calm: () => true, matchMedia: () => ({ matches: true }),
    currentHistory: () => game.history.map((words, i) => ({ key: `t${i}`, title: `Turn ${i}`, lines: [{ key: `h${i}`, line: words }] })).reverse(),
    reducedMotion: () => reduce, time: (ms: number) => ms, freshLine: newLine(), placeFloating() {}, copyMovesButton: node, showGameDialog() {}, closeGameDialog() {},
    screen: { scrollTop: 0, dataset: { layout: 'portrait' } }, floatingSource: null, gameHelp: null, shown: null, update() {},
  };
  runInNewContext(page, scope);
  return { ink, colors, dialog, node, game, scope, draw: scope.renderHistory as () => void, wait: (ms: number) => vi.advanceTimersByTime(ms) };
}
it('shows the free card and move together in play order, without the preceding turn', () => {
  const { scope, draw, node } = historyScreen();
  const records: string[] = [];
  const steps = ['Flight a2 → h4', 'Freeze h4', 'Pawn e7 → e5'].map((words, i) => ({
    pos: { turn: i ? 1 : 0 }, move: { words },
  }));
  const line = (i: number) => ({ key: 'h' + i, line: steps[i].move.words });
  Object.assign(scope, {
    player: 0, onlineActive: true, game: { history: steps },
    currentHistory: () => [{ lines: [line(2), line(1)] }, { lines: [line(0)] }],
    slipMove: (_: unknown, step: { words: string }) => step.words,
    el: (_: string, name: string, words: string) => {
      if (name === 'play-history-record') records.push(words);
      return node(name, words);
    },
  });
  draw();
  expect(records).toEqual(['Opponent · Freeze h4 + Pawn e7 → e5', 'You · Flight a2 → h4']);
});
it('names the last three complete turns, with each action in play order, even when the row is shortened', () => {
  const { scope, draw, game, node } = historyScreen();
  const label = vi.fn();
  scope.historyButton = { ...node(), setAttribute: label };
  draw();
  expect(label).toHaveBeenCalledWith('aria-label', 'History: No moves.');
  game.history.push('Earlier move.', 'Flight to h4.', 'Freeze h4.', 'Pawn to e5.', 'Pawn to e4.');
  const line = (i: number) => ({ key: 'h' + i, line: game.history[i] });
  scope.currentHistory = () => [[4], [3, 2], [1], [0]].map(turn => ({ lines: turn.map(line) }));
  draw();
  expect(label).toHaveBeenCalledWith('aria-label', 'History: Pawn to e4. Freeze h4. Pawn to e5. Flight to h4.');
});
it('only the new history line takes its ink, one time; a redraw keeps its place in the 160 ms and starts nothing again', () => {
  const { ink, game, draw, wait } = historyScreen();
  game.history.push('e2 to e4'); draw(); // the first draw of a game: Continue, a reload
  expect(ink).toEqual([]);
  game.history.push('e7 to e5'); draw();
  expect(ink).toEqual([['e7 to e5', 0]]);
  wait(60); draw(); // a resize or a notice in the 160 ms
  expect(ink.slice(1)).toEqual([['e7 to e5', 60]]);
  wait(100); draw(); wait(5000); draw(); // Replay, a resize, a notice later
  expect(ink).toHaveLength(2);
});
it('an opened History shows its lines still; a line that comes while it is open takes its ink there too', () => {
  const { ink, game, draw, wait, scope } = historyScreen();
  game.history.push('e2 to e4'); draw(); game.history.push('e7 to e5'); draw(); wait(200); ink.length = 0;
  (scope.openGameHistory as () => void)(); (scope.toggleScroll as (kind: string, source: unknown) => void)('history', scope.historyButton);
  expect(scope.scrollOpen).toBe('history');
  expect(ink).toEqual([]);
  game.history.push('g1 to f3'); draw();
  expect(ink).toEqual([['g1 to f3', 0], ['g1 to f3', 0]]); // the strip and the open panel
});
it('a History that opens in the 160 ms shows no motion, also in a redraw; only the view that showed the line keeps it', () => {
  const { ink, dialog, node, game, draw, wait, scope } = historyScreen(), toggle = scope.toggleScroll as (kind: string, source: unknown) => void;
  scope.closeFloating = () => { scope.scrollOpen = null; draw(); };
  draw(); game.history.push('e2 to e4'); draw(); ink.length = 0;
  toggle('history', scope.historyButton); dialog.body = node(); draw(); // the same millisecond
  wait(60); draw();
  expect(new Set(ink.map(([, ms]) => ms))).toEqual(new Set([0, 60]));
  expect(ink.filter(([, ms]) => ms === 60)).toHaveLength(1); // the strip alone
  expect(ink.filter(([, ms]) => ms === 0)).toHaveLength(3); // the strip: the close, the open and the redraw
  game.history.push('e7 to e5'); ink.length = 0; draw();
  expect(ink).toHaveLength(3); // the strip, the panel and the dialog are open
  toggle('history', scope.historyButton); dialog.body = null; toggle('history', scope.historyButton); ink.length = 0;
  wait(60); draw();
  expect(ink).toEqual([['e7 to e5', 60]]); // a History that closes and opens again
});
it('the new line starts in a brown that has a contrast of 4.5:1 or more on paper', () => {
  const { colors, game, draw } = historyScreen();
  draw(); game.history.push('e2 to e4'); draw();
  const tokens = readFileSync(new URL('../ui/tokens.css', import.meta.url), 'utf8');
  const value = (name: string): string => { const word = tokens.match(new RegExp(`${name}: ([^;]+);`))![1]; return word.startsWith('var(') ? value(word.slice(4, -1)) : word; };
  const light = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4).reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
  expect(colors.size).toBe(1);
  const ink = light(value([...colors][0].slice(4, -1)));
  for (const paper of ['--paper-50', '--paper-0']) expect((light(value(paper)) + .05) / (ink + .05)).toBeGreaterThanOrEqual(4.5);
});
it('reduced motion and a shorter history move no line', () => {
  const still = historyScreen({ reduce: true });
  still.draw(); still.game.history.push('e2 to e4'); still.draw();
  expect(still.ink).toEqual([]);
  vi.useRealTimers();
  const back = historyScreen();
  back.game.history.push('e2 to e4', 'e7 to e5'); back.draw(); back.game.history.pop(); back.draw();
  expect(back.ink).toEqual([]);
});
it('a game that opens starts with no new line', () => {
  expect(main.slice(main.indexOf('async function start('), main.indexOf('historyStrip = el('))).toContain('freshLine = newLine();');
});
it('a close of History sets the scroll of the screen back to 0 before the screen stops to scroll', () => {
  const { scope } = historyScreen(), screen = scope.screen as { scrollTop: number };
  let scrollAtUpdate = -1;
  scope.update = () => { scrollAtUpdate = screen.scrollTop; }; // update() drops data-history-open: the screen is no scroll container after it
  (scope.toggleScroll as (kind: string, source: unknown) => void)('history', scope.historyButton);
  screen.scrollTop = 73; // a finger scrolls the screen while the list is open
  (scope.closeFloating as (focus?: boolean) => void)(false); // Collapse, Escape or an outside press
  expect(scope.scrollOpen).toBe(null);
  expect(scrollAtUpdate).toBe(0);
  screen.scrollTop = 40; scrollAtUpdate = -1;
  (scope.closeFloating as (focus?: boolean) => void)(false); // a close with no open History keeps the scroll
  expect(scrollAtUpdate).toBe(40);
});

it.each([[1280, 800, 540, 644], [1024, 600, 502, 596]])('opens History over both portraits above the controls at %i × %i', (width, height, top, bottom) => {
  const l = gameLayout(width, height, 'both'), values = new Map<string, string>();
  const style = { getPropertyValue: (key: string) => values.get(key) ?? '', setProperty: (key: string, value: string) => values.set(key, value) };
  for (const [key, size] of Object.entries({ 'board-x': l.boardX, board: l.board, gap: l.gap, rail: l.col, 'rail-top': l.railTop }))
    style.setProperty('--' + key, size + 'px');
  const node = { style, dataset: {}, setAttribute() {}, classList: { toggle() {} }, getBoundingClientRect: () => ({ top: 0, left: 0, width, height }) };
  const place = main.slice(main.indexOf('function placeFloating()'), main.indexOf('function outsidePanel('));
  runInNewContext(transformSync('main.ts', place + '\nplaceFloating();').code, {
    screen: { ...node, scrollTop: 0, dataset: { layout: 'wide', form: l.form } }, reader: node,
    scrollPanel: node, historyButton: node, controls: { element: { getBoundingClientRect: () => ({ top, bottom }) } },
    text: {}, shown: null, reading: 'normal', scrollOpen: 'history', floatingSource: null, historyPanelBox,
  });
  expect(values.get('--panel-top')).toBe(l.railTop + 'px');
  expect(values.get('--panel-height')).toBe(top - l.railTop - 8 + 'px');
  expect(values.get('--panel-left')).toBe(l.boardX + l.board + l.gap + 'px');
  expect(values.get('--panel-width')).toBe(l.col + 'px');
});
