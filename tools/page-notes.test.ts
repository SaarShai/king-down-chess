import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { pageWithoutNotes } from '../vite.config';

it('takes only the source notes out of a game page', () => {
  expect(pageWithoutNotes("<head>\n  <!-- A note\n  on two lines. -->\n  <a href=\"https://a.test//b\">x</a><!-- end -->\n<script>\n  // A note.\n  const url = 'https://a.test'; // stays\n</script>\n"))
    .toBe("<head>\n  <a href=\"https://a.test//b\">x</a>\n<script>\n  const url = 'https://a.test'; // stays\n</script>\n");
  for (const page of ['index.html', 'next.html']) {
    const source = readFileSync(page, 'utf8'), out = pageWithoutNotes(source), code = (html: string) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
    expect(out).not.toMatch(/<!--|^\s*\/\//m);
    expect(code(out)).toHaveLength(code(source).length);
    for (const script of code(out)) expect(() => new Function(script)).not.toThrow();
    const kept = source.split('\n').filter(line => out.includes(line)).length;
    expect(kept).toBeGreaterThan(source.split('\n').length - 30);
  }
});
