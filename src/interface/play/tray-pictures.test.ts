import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it, vi } from 'vitest';

const file = new URL('./main.ts', import.meta.url), source = readFileSync(file, 'utf8');
const program = parseSync(file.pathname, source).program.body as any[];
const cut = program.filter(node => node.type === 'VariableDeclaration' && node.declarations[0].id.name === 'figure' || node.type === 'FunctionDeclaration' && node.id.name === 'decorativeImage');
const code = transformSync(file.pathname, cut.map(node => source.slice(node.start, node.end)).join('\n')).code;

it.each([['paper', ['picture', 'rook-w']], ['pixel', undefined], ['classic', undefined]] as const)('asks for a tray picture in the mode of the board, before its address: %s', (boardStyle, behind) => {
  const steps: string[] = [], standBehind = vi.fn();
  const picture = { style: {}, addEventListener() {}, set crossOrigin(mode: string) { steps.push(mode); }, set src(url: string) { steps.push(url); }, toString: () => 'picture' };
  runInNewContext(code + "\nfigure('rook-w')", { el: () => picture, pieceArt: (name: string) => '/' + name, boardStyle, paperCode: { standBehind } });
  // The board reads its pictures into a canvas in this mode. Another mode is another request for the same file.
  expect(steps).toEqual(['anonymous', '/rook-w']);
  expect(standBehind.mock.calls.map(call => call.map(String))).toEqual(behind ? [behind] : []);
});
