import { readFileSync } from 'node:fs';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it } from 'vitest';
import { setupWaits } from '../people/host/games';

// A game against a person, from the first answer of the server to the board. The page's real functions run here on a
// small stand-in page. Any other name takes any call.
const file = new URL('./main.ts', import.meta.url), source = readFileSync(file, 'utf8'), program = parseSync(file.pathname, source).program.body;
const names = ['receiveOnline'];
const code = transformSync(file.pathname, program.filter(node => node.type === 'FunctionDeclaration' && names.includes(node.id?.name ?? ''))
  .map(node => source.slice(node.start, node.end)).join('\n')).code;
const soft: any = new Proxy(function () {}, {
  get: (_, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : key === Symbol.iterator ? () => [][Symbol.iterator]() : soft,
  set: () => true, apply: () => soft, construct: () => soft,
});
const el = (tag: string, name = '', words = '') => ({ tag, name, words, children: [] as any[], focus() {}, append(...parts: any[]) { this.children.push(...parts); }, querySelector() { return this.children.find(child => child.tag === 'h1'); } });
function page(own: object = {}) {
  const at: any = {
    onlineActive: true, onlineState: undefined, onlineReconnecting: false, mountingOnline: false, shownRevision: -1, board: undefined, arrangement: undefined, arrangementGame: '', people: undefined,
    el, button: (words: string) => el('button', '', words), text: { home: 'Home' }, takeOnlineNotice: () => '', onlineActions: () => el('section'), setupWaits,
    root: { page: undefined as any, replaceChildren(shown: any) { this.page = shown; }, querySelector: () => null }, ...own,
  };
  const scope = new Proxy(at, {
    has: (own, key) => typeof key === 'string' && (key in own || !(key in globalThis)),
    get: (own, key) => key === Symbol.unscopables ? undefined : key in own ? own[key as string] : soft,
  });
  return { at, ...new Function('page', `with (page) { ${code}; return { receiveOnline }; }`)(scope) };
}

it.each([
  ['White is ready, Black is away', 0, [true, false], 'bo', ['Waiting for bo', 'The game starts when bo opens it.']],
  ['Black waits for White, who is away', 1, [false, false], 'bo', ['Waiting for bo', 'The game starts when bo opens it.']],
  ['this page confirms White', 0, [false, false], 'bo', ['Getting the game ready']],
  ['this page confirms Black', 1, [true, false], 'bo', ['Getting the game ready']],
  ['the other player has no name', 0, [true, false], null, ['Getting the game ready']],
] as const)('says who a joined game waits for: %s', (_, seat, ready, handle, words) => {
  const { at, receiveOnline } = page();
  receiveOnline({ phase: 'setup', connection: 'online', view: { game_id: 'g', status: 'setup', seat, ready }, opponent: { handle } });
  expect(at.root.page.children.filter((part: any) => ['h1', 'p'].includes(part.tag)).map((part: any) => part.words)).toEqual(words);
});
