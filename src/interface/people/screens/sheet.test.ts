// The People sheet opens with the fade of the other sheets: 120 ms at its place, with no travel. So each control takes a
// press at its final place from the first frame (tools/verify-ui-sweep.mjs, part "sheets", case "People"). The close has
// no motion, and reduced motion is as before. The first test reads every CSS file of src/, so a later rule that brings a
// slide back fails it too (the two rule-text tests do not see such a rule).
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const people = read('./people.css'), menus = read('../../play/menus.css'), paper = read('../../play/paper-skin-screens.css');
const tokens = read('../../ui/tokens.css');
const src = new URL('../../../', import.meta.url);
const files = readdirSync(src, { recursive: true }).map(String).filter(file => file.endsWith('.css'));
const css = (file: string) => readFileSync(new URL(file, src), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const keyframes = new Map(files.flatMap(file => [...css(file).matchAll(/@keyframes ([\w-]+) \{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)].map(m => [m[1], m[2]] as const)));
const animation = (block: string) => block.match(/(?:^|[;\s])animation:\s*([^;]+)/)?.[1].trim();
/** The declarations of the rule that starts a line with `selector {` (a rule outside an at-rule and outside a list). */
function rule(text: string, selector: string) {
  const found = text.match(new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`, 'm'));
  expect(found, selector).not.toBeNull();
  return found![1];
}
const MOVE = /transform|translate|rotate|scale/;

it('each rule that animates the People sheet box uses a fade that moves nothing (all CSS of src/)', () => {
  // The subject of the selector is the dialog itself (not a part such as .people-sheet .profile-portrait or ::backdrop).
  const rules = files.flatMap(file => [...css(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selector]) => selector.split(',').some(part => /\.people-sheet(\[[^\]]*\])?$/.test(part.trim())))
    .map(([, selector, body]) => ({ where: `${file}: ${selector.trim()}`, animation: animation(body) }))
    .filter(found => found.animation));
  // people.css: the rule and its two reduce rules; paper-skin-screens.css: the rule and its two reduce lists.
  expect(rules.length).toBeGreaterThanOrEqual(6);
  for (const found of rules) {
    const name = found.animation!.split(/\s+/)[0];
    expect(['kd-fade', 'kd-paper-fade'], found.where).toContain(name);
    expect(keyframes.get(name), name).toMatch(/opacity: 0;[\s\S]*opacity: 1;/);
    expect(keyframes.get(name), name).not.toMatch(MOVE);
  }
});

it('the People sheet uses the fade, token and timing of the Menu sheet on both skins', () => {
  expect(animation(rule(people, '.people-sheet'))).toBe('kd-fade var(--dur-reduced-in) linear');
  expect(animation(rule(people, '.people-sheet'))).toBe(animation(rule(menus, '.kd-dialog.sheet-dialog')));
  const sheet = rule(paper, ":root[data-skin='paper'] .people-sheet");
  expect(animation(sheet)).toBe('kd-paper-fade var(--dur-reduced-in, 120ms) linear both');
  expect(animation(sheet)).toBe(animation(rule(paper, ":root[data-skin='paper'] .kd-dialog.sheet-dialog")));
  expect(sheet).not.toMatch(MOVE);
  expect(tokens).toMatch(/--dur-reduced-in: 120ms;/);
});

it('reduced motion keeps its fade on both skins', () => {
  expect(people).toContain('@media (prefers-reduced-motion: reduce) { .people-sheet { animation: kd-fade var(--motion-fade) var(--ease-linear); } }');
  expect(people).toContain(":root[data-motion='reduce'] .people-sheet { animation: kd-fade var(--motion-fade) var(--ease-linear); }");
  for (const list of [paper.match(/:root\[data-skin='paper'\]\[data-motion='reduce'\] \.kd-sheet,[^{]*\{([^}]*)\}/), paper.match(/@media \(prefers-reduced-motion: reduce\) \{\s*:root\[data-skin='paper'\] \.kd-sheet,[^{]*\{([^}]*)\}/)]) {
    expect(list?.[0]).toContain('.people-sheet');
    expect(animation(list![1])).toBe('kd-paper-fade var(--dur-reduced-in, 120ms) linear both');
  }
});
