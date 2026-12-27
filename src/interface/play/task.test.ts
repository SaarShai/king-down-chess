import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { TACTICS_PACK } from '../../puzzles';
import { CAMPAIGN } from '../../puzzles/campaign';
import { goalLine } from '../learn/controller';
import { fitPaper, readTask } from './task';

it('reads a mate goal in large words and leaves the rest for the line below', () => {
  expect(readTask('Mate in 1. The Ogre can push a Guard.')).toEqual({ goal: 'Checkmate in 1', line: 'The Ogre can push a Guard.' });
  expect(readTask('Force mate within two turns.')).toEqual({ goal: 'Checkmate in 2', line: '' });
  expect(readTask('Now mate in 1.')).toEqual({ goal: 'Checkmate in 1', line: '' });
  expect(readTask('Your King is in check. Block it and mate in 1.')).toEqual({ goal: 'Checkmate in 1', line: 'Your King is in check. Block it.' });
  expect(readTask('Find the only move that holds the draw.')).toEqual({ goal: 'Find the only move that holds the draw', line: '' });
  expect(readTask('Capture the Queen. Shoot over the Pawn.')).toEqual({ goal: 'Capture the Queen', line: 'Shoot over the Pawn.' });
});

it('has room for the goal and the hint of each Daily and Learn puzzle', () => {
  for (const prompt of [...TACTICS_PACK.map(p => p.prompt), ...CAMPAIGN.map(step => goalLine(step.puzzle))]) {
    const { goal, line = '' } = readTask(prompt);
    expect(goal, prompt).not.toBe('');
    expect(goal.length, goal).toBeLessThanOrEqual(44);
    expect(line.length, line).toBeLessThanOrEqual(80);
    expect(goal, prompt).not.toMatch(/\bmate (?:with)?in\b/);
  }
});

it('puts "Not this move." in the place of the goal after a wrong move, and the paper keeps its size', () => {
  const css = readFileSync(new URL('./oak/task.css', import.meta.url), 'utf8');
  expect(css).toContain('.task-paper:has(.trap-why) :is(.task-goal, .task-line, .task-replay) { display: none; }');
  expect(css).not.toMatch(/data-trap|Try again/);
});

it('measures a long answer again when the large letters arrive late and are wider', async () => {
  let loaded = () => {};
  const fonts = { status: 'loaded', ready: Promise.resolve() }, dataset: Record<string, string> = {};
  // Large letters (step 2) take 4 rows before their file is there and 5 rows after it; the smaller ones of step 3 fit.
  const words = { offsetTop: 4, get offsetHeight() {
    if (dataset.fit === '3') return 90;
    if (dataset.fit !== '2') return 140;
    if (fonts.status === 'loaded' && !late) { late = true; fonts.status = 'loading'; fonts.ready = new Promise(done => { loaded = () => { fonts.status = 'loaded'; done(); }; }); }
    return fonts.status === 'loading' ? 117 : 146;
  } };
  let late = false;
  class Paper { dataset = dataset; isConnected = true; clientHeight = 132; parentElement = null; matches() { return true; } querySelector() { return words; } removeAttribute() { delete dataset.fit; } }
  vi.stubGlobal('HTMLElement', Paper); vi.stubGlobal('document', { fonts });
  try {
    fitPaper(new Paper() as unknown as Element);
    await new Promise(done => setTimeout(done));
    expect(dataset.fit).toBe('2');
    loaded(); await new Promise(done => setTimeout(done));
    expect(dataset.fit).toBe('3');
  } finally { vi.unstubAllGlobals(); }
});
