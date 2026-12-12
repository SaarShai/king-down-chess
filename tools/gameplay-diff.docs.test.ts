import { expect, it } from 'vitest';
import { gameplayFaults } from './gameplay-diff.mjs';
import { pathPlan } from './lib/ci-paths.mjs';

const id = 'KD-2026-12-12-BEAST-03';
const decisions = `## ${id}\n`;
const rule = ['M', 'docs/RULES.md'];

it.each(['rules/rules', 'rules/registry', 'rules/setup', 'rules/engine', 'rules/game-config', 'content/cards'])(
  'requires both a rule update and real decision for src/%s', file => {
    const code = ['M', `src/${file}.ts`];
    expect(gameplayFaults([code], '', decisions)).toHaveLength(2);
    expect(gameplayFaults([code, ['D', rule[1]]], id, decisions)).toHaveLength(1);
    expect(gameplayFaults([code, rule], `<!-- ${id} --> KD-NOT-FOUND`, decisions)).toHaveLength(1);
    expect(gameplayFaults([code, rule], `Decision: ${id}`, decisions)).toEqual([]);
    expect(gameplayFaults([code], 'No-rule-change:   ', decisions)).toHaveLength(2);
    expect(gameplayFaults([code], 'No-rule-change: split a helper\nOther text', decisions)).toHaveLength(2);
    expect(gameplayFaults([code], 'Change\r\n\r\nNo-rule-change: split a helper\r\n', decisions)).toEqual([]);
    expect(gameplayFaults([code], 'No-rule-change: rename a helper\n<!-- capy-badge:start -->\n<a/>\n<!-- capy-badge:end -->', decisions)).toEqual([]);
  });

it.each(['FRAMEWORK', 'BACKLOG', 'GRAVEYARD', 'STATUS', 'ROADMAP'])('refuses new %s files, not old or archived ones', name => {
  const path = `notes/${name.toLowerCase()}.md`;
  expect(gameplayFaults([['A', path]], 'No-rule-change: refactor', '')).toHaveLength(1);
  expect(gameplayFaults([['M', path], ['D', path], ['A', `docs/archive/${path}`]], '', '')).toEqual([]);
});

it('runs the short docs plan only with a green base and no other changes', () => {
  const docs = [rule[1], 'docs/QUEUE.md', 'docs/gameplay/DECISIONS.md', 'docs/gameplay/bot-brain.json',
    'docs/balance/evidence/study-1.json'].map(path => ({ path }));
  expect(pathPlan(docs, true).mode).toBe('docs');
  expect(pathPlan(docs, false).mode).toBe('full');
  expect(pathPlan([...docs, { path: 'src/rules/rules.ts' }], true).mode).toBe('full');
});
