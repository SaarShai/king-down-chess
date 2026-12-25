import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../../game';
import { historyGroups, moveTranscript, newLine } from './history';
import { parseTranscript, replayTranscript } from '../../rules/transcript';
import { toFen } from '../../rules/setup';
import { POWERS_BALANCED } from '../../rules/rules';
import { sentence } from './texts';
import { moveWords } from './move-words';
import { whyMove } from './say';
import type { ScrollTurn } from './scroll';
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
it('omits pass lines and empty completed turns', () => {
  expect(historyGroups([{pos,move:{...move,pass:true}}], [], sentence, () => '', '')).toEqual([]);
});

const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
const page = transformSync('main.ts', parseSync('main.ts', main).program.body
  .filter(node => node.type === 'FunctionDeclaration' && ['historyRows', 'renderHistory', 'openGameHistory', 'scrollTurns'].includes(node.id?.name ?? ''))
  .map(node => main.slice(node.start, node.end)).join('\n')).code;
afterEach(() => { vi.useRealTimers(); });
/** The real drawing of the Move history dialog with stub nodes: `ink` holds each line that moves and its place in the 160 ms. */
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
    document: { querySelector: (selector: string) => selector === '.history-dialog .sheet-body' ? dialog.body : null, activeElement: null }, performance,
    game, playingAction: null, text: { history: 'History', noHistory: 'No moves.' }, el: (_: string, name: string, words: string) => node(name, words), line: node, closeX: node,
    currentHistory: () => game.history.map((words, i) => ({ key: `t${i}`, title: `Turn ${i}`, lines: [{ key: `h${i}`, line: words }] })).reverse(),
    reducedMotion: () => reduce, time: (ms: number) => ms, freshLine: newLine(), copyMovesButton: node, focusLastTurn() {}, closeGameDialog() {},
    showGameDialog: (made: { body: unknown }) => { dialog.body = made; },
  };
  runInNewContext(page, scope);
  return { ink, colors, dialog, node, game, scope, draw: scope.renderHistory as () => void, wait: (ms: number) => vi.advanceTimersByTime(ms) };
}
it('the line of a rival action comes with its last blow, or with the landing of a move that captures nothing', () => {
  const read = (moves: string[], playing: object) => {
    const game = new Game('RNBQKBNR', { kings: [null, null], classicChess: true });
    expect(game.playLan(moves)).toBe(moves.length);
    const { scope } = historyScreen(), { pos, move } = game.history.at(-1)!;
    Object.assign(scope, { game, player: 0, onlineActive: false, text: { you: 'You' }, rivalName: () => 'Shadow King', moveWords, whyMove,
      gameWords: (words: string) => words, stateMarks: () => ({}), piece: () => 0, playingAction: { before: pos, move, ...playing } });
    return (scope.scrollTurns as () => ScrollTurn[])()[0].words;
  };
  const castles = ['e2-e4', 'e7-e5', 'Ng1-f3', 'Ng8-f6', 'Bf1-c4', 'Bf8-c5', 'Nb1-c3', 'O-O'], captures = ['e2-e4', 'd7-d5', 'Nb1-c3', 'd5xe4'];
  expect(read(castles, {})).toBe('Knight b1 to c3');
  expect(read(castles, { landed: {} })).toBe('King e8 to g8');
  expect(read(captures, {})).toBe('Knight b1 to c3');
  expect(read(captures, { hits: 1 })).toBe('Pawn captures Pawn');
  expect(read(captures, { landed: {} })).toBe('Pawn captures Pawn');
  // A Replay shows a turn that the list has already.
  expect(read(captures, { again: true })).toBe('Pawn captures Pawn');
});
it('writes a free card and the move after it as one turn of the scroll, the newest turn first', () => {
  const played = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [{ king: 'Frost', power: 'Freeze' }, null] });
  const freeze = played.legal.find(m => m.power === 'freeze')!;
  played.play(freeze);
  expect(played.playLan(['e2-e4', 'e7-e5'])).toBe(2);
  const { scope } = historyScreen();
  Object.assign(scope, { game: played, player: 0, onlineActive: false, text: { you: 'You' }, rivalName: () => 'Shadow King', moveWords, whyMove,
    gameWords: (words: string) => words, stateMarks: () => ({}), piece: () => 0 });
  const turns = (scope.scrollTurns as () => ScrollTurn[])();
  expect(turns.map(({ who, own, words, step }) => ({ who, own, words, step }))).toEqual([
    { who: 'Shadow King', own: false, words: 'Pawn e7 to e5', step: 3 },
    { who: 'You', own: true, words: `${moveWords(played.history[0].pos, freeze)}, Pawn e2 to e4`, step: 2 },
  ]);
});
it('names an always-on power in the first turn that needs it, and not again', () => {
  const played = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, { king: 'Shadow', power: 'Darkness' }] });
  expect(played.playLan(['e2-e4', 'e7-d6', 'a2-a3', 'a7-b6'])).toBe(4);
  const { scope } = historyScreen();
  Object.assign(scope, { game: played, player: 0, onlineActive: false, text: { you: 'You' }, rivalName: () => 'Shadow King', moveWords, whyMove,
    gameWords: (words: string) => words, stateMarks: () => ({}), piece: () => 0 });
  expect((scope.scrollTurns as () => ScrollTurn[])().map(turn => turn.why)).toEqual([undefined, undefined, 'Darkness: pawns can step diagonally.', undefined]);
});
it('only the new history line takes its ink, one time; a redraw keeps its place in the 160 ms and starts nothing again', () => {
  const { ink, game, draw, wait, dialog, node } = historyScreen();
  dialog.body = node();
  game.history.push('e2 to e4'); draw(); // the first draw of a game: Continue, a reload
  expect(ink).toEqual([]);
  game.history.push('e7 to e5'); draw();
  expect(ink).toEqual([['e7 to e5', 0]]);
  wait(60); draw(); // a resize or a notice in the 160 ms
  expect(ink.slice(1)).toEqual([['e7 to e5', 60]]);
  wait(100); draw(); wait(5000); draw(); // Replay, a resize, a notice later
  expect(ink).toHaveLength(2);
});
it('a History that opens shows its lines still, also in the 160 ms; a line that comes while it is open takes its ink', () => {
  const { ink, game, draw, wait, scope } = historyScreen();
  game.history.push('e2 to e4'); draw(); game.history.push('e7 to e5'); draw();
  (scope.openGameHistory as () => void)(); wait(60); draw();
  expect(ink).toEqual([]);
  game.history.push('g1 to f3'); draw();
  expect(ink).toEqual([['g1 to f3', 0]]);
});
it('the new line starts in a brown that has a contrast of 4.5:1 or more on paper', () => {
  const { colors, game, draw, dialog, node } = historyScreen();
  dialog.body = node(); draw(); game.history.push('e2 to e4'); draw();
  const tokens = readFileSync(new URL('../ui/tokens.css', import.meta.url), 'utf8');
  const value = (name: string): string => { const word = tokens.match(new RegExp(`${name}: ([^;]+);`))![1]; return word.startsWith('var(') ? value(word.slice(4, -1)) : word; };
  const light = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4).reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
  expect(colors.size).toBe(1);
  const ink = light(value([...colors][0].slice(4, -1)));
  for (const paper of ['--paper-50', '--paper-0']) expect((light(value(paper)) + .05) / (ink + .05)).toBeGreaterThanOrEqual(4.5);
});
it('reduced motion and a shorter history move no line', () => {
  const still = historyScreen({ reduce: true });
  still.dialog.body = still.node(); still.draw(); still.game.history.push('e2 to e4'); still.draw();
  expect(still.ink).toEqual([]);
  vi.useRealTimers();
  const back = historyScreen();
  back.dialog.body = back.node(); back.game.history.push('e2 to e4', 'e7 to e5'); back.draw(); back.game.history.pop(); back.draw();
  expect(back.ink).toEqual([]);
});
it('a game that opens starts with no new line', () => {
  expect(main.slice(main.indexOf('async function start('), main.indexOf('screen.append(opponent, boardBox'))).toContain('freshLine = newLine();');
});
