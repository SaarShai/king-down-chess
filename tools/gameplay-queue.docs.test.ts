import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('keeps a single ordered queue with a reason and a PR or branch for every question', () => {
  const text = readFileSync('docs/QUEUE.md', 'utf8');
  const sections = text.split(/^## /m).slice(1);
  expect(sections.map(section => section.split('\n')[0])).toEqual(['In progress', 'Next', 'Parked or retired']);
  const ids = new Set<string>();
  for (const section of sections) {
    const [heading, header, separator, ...rows] = section.trim().split('\n').filter(Boolean);
    const width = heading === 'In progress' ? 5 : 4;
    const cells = (line: string) => line.split('|').slice(1, -1).map(s => s.trim());
    expect(cells(header)).toHaveLength(width);
    expect(cells(separator)).toEqual(Array(width).fill('---'));
    for (const row of rows) {
      const fields = cells(row);
      expect(fields, row).toHaveLength(width);
      expect(fields.every(Boolean), row).toBe(true);
      expect(ids.has(fields[0]), fields[0]).toBe(false);
      ids.add(fields[0]);
      expect(fields.at(-2), row).toMatch(/[a-z]{3}/i);
      expect(fields.at(-1), row).toMatch(/^\[[^\]]+\]\(https:\/\/github\.com\/SaarShai\/king-down-chess\/(?:pull\/[1-9]\d*|tree\/[\w./-]+)\)$/);
    }
  }
});
