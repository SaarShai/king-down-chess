import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { SCENES, TRY_PIECES } from '../../finish/scenes';

// next.html cannot import: the cover of a piece link repeats the pieces and the titles of their scenes.
it('gives each piece link its cover, with the title of its scene', () => {
  const page = readFileSync('next.html', 'utf8');
  const script = page.split('<script id="link-scene">')[1].split('</script>')[0];
  for (const piece of TRY_PIECES) expect(script).toContain(`${piece}: '${SCENES[piece].title}'`);
  expect(page).toContain(`/^(${TRY_PIECES.join('|')})$/`);
});
