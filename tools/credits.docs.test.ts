// The Credits page must name each kind of source that the sound record holds (docs/sounds/LICENSES.md). When sounds or
// voices get a new source, add a row here and a name on the page.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const files = readFileSync('docs/sounds/LICENSES.md', 'utf8').split('\n').filter(line => line.startsWith('| `'));
const page = readFileSync('public/credits.html', 'utf8');

test.each([
  ['Sound effects', 'Stability AI', 'Stability AI Stable Audio'],
  ['Sound effects', 'OpenAI terms', "OpenAI's sound tool"],
  ['Sound effects', 'freesound.org/people', 'freesound.org'],
  ['Sound effects', 'VSCO-2-CE', 'VSCO 2 Community Edition'],
  ['Music', 'VSCO 2 Community Edition and VCSL', 'VSCO 2 Community Edition'],
  ['Music', 'VSCO 2 Community Edition and VCSL', 'Versilian Community Sample Library'],
  ['Voices', 'Google Flow scene', 'Google Flow'],
  ['Voices', 'video API', "Google's video API"],
])('%s: the record has files from "%s", so the page names %s', (heading, source, name) => {
  expect(files.filter(line => line.includes(source)).length).toBeGreaterThan(0);
  expect(page.split(`<h2>${heading}</h2>`)[1].split('</ul>')[0]).toContain(name);
});
