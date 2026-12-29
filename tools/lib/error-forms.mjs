/** Read error message literals at build time. Template values never enter a report. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseSync, Visitor } from 'rolldown/utils';

export function sourceErrorForms(root = 'src') {
 const forms = new Map();
 function visitFile(path) {
  const source = readFileSync(path, 'utf8');
  const parsed = parseSync(path, source);
  if (parsed.errors.length) throw new Error('Cannot read source error forms');
  // Rolldown decodes the tree on demand. Keep escaped identifiers such as f\u0061il.
  if (!/\b(?:throw|fail|failure)\b|\\u/.test(source) && !(/\bnew\b/.test(source) && source.includes('Error'))) return;
  function visit(node) {
   if (node.type === 'NewExpression' && /Error$/.test(source.slice(node.callee.start, node.callee.end)) || node.type === 'ThrowStatement' && node.argument?.type === 'CallExpression' || node.type === 'CallExpression' && ['fail', 'failure'].includes(node.callee.name)) {
    const args = node.type === 'ThrowStatement' ? node.argument.arguments : node.arguments;
    const call = node.type === 'ThrowStatement' ? node.argument : node;
    const name = call.callee.name;
    // Native errors put the message first; app errors put it after the code and status.
    const text = args[name === 'AggregateError' ? 1 : /^(?:Error|TypeError|RangeError|ReferenceError|SyntaxError|URIError|EvalError)$/.test(name) ? 0 : args.length - 1];
    if (text && (text.type === 'Literal' && typeof text.value === 'string' || text.type === 'TemplateLiteral')) {
     const parts = text.type === 'TemplateLiteral' ? text.quasis.map(part => part.value.cooked) : [text.value];
     // A form without a word identifies nothing: `${status} ${url}` would match every message with a space.
     if (parts.some(part => /[A-Za-z]{2}/.test(part ?? ''))) forms.set(JSON.stringify(parts), parts);
    }
   }
  }
  new Visitor({ NewExpression: visit, ThrowStatement: visit, CallExpression: visit }).visit(parsed.program);
 }

 function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
   const path = join(dir, entry.name);
   if (entry.isDirectory()) walk(path);
   else if (/\.(?:ts|mjs)$/.test(entry.name) && !/\.(?:test|d)\.(?:ts|mjs)$/.test(entry.name)) visitFile(path);
  }
 }
 walk(root);
 return [...forms.values()].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
