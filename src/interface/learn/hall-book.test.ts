import { beforeAll, expect, test } from 'vitest';
import * as dots from '../play/page/dots';
import { open, widthOf } from '../play/page/letters';
import { CAMPAIGN_IDS } from '../../puzzles/campaign';
import { firstState, type LearnState } from '../../puzzles/campaign-store';
import { courseOf, lay, phoneLesson } from './hall-book';

beforeAll(() => open(dots));
const learnt = (n: number): LearnState => ({ ...firstState(), solved: CAMPAIGN_IDS.slice(0, n) });

test('the book has the course of the map: 22 lessons, one next, and the words of its button', () => {
  const fresh = courseOf(firstState(), 0);
  expect(fresh.lessons.map(({ act, n }) => `${act}${n}`)).toEqual([...Array.from({ length: 8 }, (_, i) => `0${i + 1}`), ...Array.from({ length: 6 }, (_, i) => `1${i + 1}`), ...Array.from({ length: 8 }, (_, i) => `2${i + 1}`)]);
  expect([fresh.at, fresh.tag, fresh.action, fresh.lessons.filter(lesson => lesson.state !== 'locked').length]).toEqual([0, '0/22', 'Start', 1]);
  const later = courseOf({ ...firstState(), solved: ['tc-a2-beast-three-in-a-row'] }, 2);
  expect([later.at, later.tag, later.action, ...later.lessons.slice(0, 4).map(lesson => lesson.state)]).toEqual([2, '2/22', 'Continue', 'solved', 'solved', 'next', 'locked']);
  const all = courseOf({ ...learnt(20), completedAt: '2026-12-26T00:00:00.000Z' }, 3);
  expect([all.tag, all.action, all.lessons.every(lesson => lesson.state === 'solved')]).toEqual(['22/22', 'Replay puzzle', true]);
  // Without the opening boards the twenty links stay.
  expect(courseOf(firstState()).lessons).toHaveLength(20);
});

test('every lesson has room on its page', () => {
  for (const earned of [0, 3]) for (const { title, rule } of courseOf(firstState(), earned).lessons) {
    const head = lay(title, 28), body = lay(rule, 18); expect([head.join(' '), body.join(' ')]).toEqual([title, rule]);
    expect(head.length, title).toBeLessThan(3); expect(body.length, rule).toBeLessThan(4);
    for (const text of head) expect(widthOf(text, 28), text).toBeLessThan(180); for (const text of body) expect(widthOf(text, 18), text).toBeLessThan(190);
  }
});

test('every lesson has room on the larger page of a phone', () => {
  for (const earned of [0, 3]) for (const lesson of courseOf(firstState(), earned).lessons) {
    const words = phoneLesson(lesson); expect(words.map(({ text }) => text).join(' '), lesson.title).toContain(lesson.rule); for (const { text, size } of words) { expect(size, text).toBeGreaterThanOrEqual(18); expect(widthOf(text, size), text).toBeLessThanOrEqual(200); }
  }
});
