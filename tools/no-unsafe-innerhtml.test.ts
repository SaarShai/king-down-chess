import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseSync, Visitor } from 'rolldown/utils';
import { expect, it } from 'vitest';

const clock = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12M6 21h12M7 3v3.5L12 12l-5 5.5V21M17 3v3.5L12 12l5 5.5V21"/></svg>';
const sinks = new Set(['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'setHTMLUnsafe']);

function markupReferences(file: string, source: string) {
 const { program, errors } = parseSync(file, source);
 expect(errors, file).toEqual([]);
 const found: string[] = [];
 let clockOffset: number | undefined;
 function check(name: unknown, offset: number) {
  if (offset === clockOffset || typeof name !== 'string' || !sinks.has(name)) return;
  const line = source.slice(0, offset).split('\n').length;
  found.push(`${file}:${line} ${name}`);
 }
 new Visitor({
  AssignmentExpression({ left, right, operator }) {
   if (clockOffset === undefined && file === 'src/interface/play/main.ts'
    && operator === '=' && left.type === 'MemberExpression'
    && source.slice(left.start, left.end) === 'icon.innerHTML'
    && right.type === 'Literal' && right.value === clock) clockOffset = left.property.start;
  },
  Identifier({ name, start }) { check(name, start); },
  Literal({ value, start }) { check(value, start); },
  TemplateElement({ value, start }) { check(value.cooked, start); },
 }).visit(program);
 return found;
}

it('keeps HTML string sinks out of the interface, API and online code', () => {
 const found = ['src/interface', 'src/api', 'src/online'].flatMap(root => readdirSync(root, { recursive: true, encoding: 'utf8' })
  .filter(name => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(name) && !/\.(?:test|spec|d)\./.test(name))
  .flatMap(name => { const file = join(root, name); return markupReferences(file, readFileSync(file, 'utf8')); }));
 expect(found, 'Use DOM methods for markup and textContent for text.').toEqual([]);
});

it('checks bracket access and interpolated assignments without counting comments', () => {
 const found = markupReferences('example.ts', [
  '// node.innerHTML = comment',
  'node["innerHTML"] = markup;',
  'node.innerHTML = `<b>${name}</b>`;',
  'node.insertAdjacentHTML("beforeend", markup);',
 ].join('\n'));
 expect(found).toEqual(['example.ts:2 innerHTML', 'example.ts:3 innerHTML', 'example.ts:4 insertAdjacentHTML']);
});
