import { expect, it } from 'vitest';
import { compileBook, compileGuide } from './compile';
import scenes from './scenes.json';

it('compiles all live entries, both examples and their one-change comparisons', () => {
  const guide = compileGuide();
  expect(guide.format).toBe('field-guide/1');
  expect(guide.entries).toHaveLength(29);
  const archer = guide.entries.find(e => e.id === 'piece/A')!;
  const shootingRule = 'It stays on its square when it shoots.';
  expect(archer.headline).toContain('Stay put. Ignore blockers.');
  expect(archer.facts.find(f => f.label === 'Captures')?.text).toContain(shootingRule);
  const demos = guide.entries.flatMap(e => e.demos);
  expect(demos).toHaveLength(58);
  expect(demos.flatMap(d => d.frames)).toHaveLength(150);
  expect(demos.filter(d => d.kind === 'edge').every(d => d.frames[0].transition === 'reset')).toBe(true);
  expect(demos.every(d => d.frames.every(f => f.cells.length === 25))).toBe(true);
});
it.each(['legalDigest', 'play', 'blocked'] as const)('rejects an invalid %s witness', key => {
  const copy = structuredClone(scenes);
  const frame = copy[0].demos[key === 'blocked' ? 1 : 0].frames[0];
  frame[key] = 'invalid';
  expect(() => compileGuide(copy)).toThrow(/Field Guide/);
});

it('requires a fresh approval receipt when the reviewed rules or wording change', () => {
  const changed = structuredClone(scenes);
  changed[0].headline += ' changed';
  expect(() => compileGuide(changed)).toThrow(/approved wording/);
  const altered = structuredClone(scenes);
  altered[0].demos[0].frames[0].stateKey = 'different';
  expect(() => compileGuide(altered)).toThrow(/PF48 contract/);
});

it('plays and checks a move and a limit for every piece, power and card in Guide', () => {
  const { entries } = compileBook();
  expect(entries).toHaveLength(45);
  for (const e of entries) {
    expect(e.demos).toHaveLength(2);
    for (const demo of e.demos) {
      const first = demo.frames[0];
      expect(first.cells.some(c => c.square === demo.tap), e.id).toBe(true);
      expect(first.transition).toBe(demo.kind === 'edge' ? 'reset' : 'play');
      expect(demo.frames.at(-1)?.transition).toBe('finish');
      for (const f of demo.frames) {
        expect(f.caption, e.id).toBeTruthy();
        expect(f.cells).toHaveLength(25);
      }
    }
  }
});
