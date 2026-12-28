// The owner's release steps (supabase/README.md) name the last migration that the server needs and the last block of
// the runtime grants. A ticket that adds a migration or a role block changes those steps in the same commit.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const read = (file: string) => readFileSync(join(import.meta.dirname, '../..', file), 'utf8');

it('names the last server migration and the last role block in the release steps', () => {
  const last = [...read('tools/plugin-db/migrate.ts').matchAll(/'(\d{4})_\w+\.sql'/g)].at(-1)![1];
  const blocks = read('plugin-deploy/runtime-role.sql').match(/^begin;$/gm)!.length;
  const readme = read('supabase/README.md');
  const texts = [
    [`\`npm run plugin:db:migrate\` applies 0002–${last}`, `the last server migration is ${last} (tools/plugin-db/migrate.ts)`],
    [`apply 0005–${last}, then blocks 3–${blocks} of \`plugin-deploy/runtime-role.sql\``,
      `the last server migration is ${last} and plugin-deploy/runtime-role.sql has ${blocks} blocks`],
    [`- \`${last}_`, `migration ${last} needs its own list item`],
  ];
  for (const [text, why] of texts) {
    expect(readme, `supabase/README.md: ${why}; change the release steps to say "${text}"`).toContain(text);
  }
});

it.each(['supabase/README.md', 'docs/specs/test-guards/issues/02-deletion-grace-utc.md'])(
  'requires 0020 before a staging deploy and production release in %s', file => {
    const text = read(file);
    expect(text).toContain('Apply 0020 on staging before a deploy that depends on it.');
    expect(text).toContain('Apply 0020 on production before the release that carries it.');
  },
);

it.each(['supabase/README.md', 'docs/specs/staging-first-game/issues/90-board-expiry-find-lock-history-limit.md'])(
  'requires 0021 before a staging deploy and production release in %s', file => {
    const text = read(file);
    expect(text).toContain('Apply 0021 on staging before a deploy that depends on it.');
    expect(text).toContain('Apply 0021 on production before the release that carries it.');
  },
);

it.each(['supabase/README.md', 'docs/specs/deletion-notice/issues/01-completion-email.md'])(
  'orders 0026, then the mail settings, then the deploy in %s', file => {
    // A deployment keeps the environment values it was made with, and the pages promise the email.
    const text = read(file);
    const steps = [
      'Apply 0026 on production before you set the mail settings.',
      'Set `RESEND_API_KEY` and `KINGDOWN_MAIL_FROM` in project `kingdown` (Production) before the deploy that carries this change.',
      'Deploy after you set them: a deployment keeps the values that it was made with, so a value set later reaches only the next deployment. If the server is already deployed, deploy it again.',
    ].map(step => text.indexOf(step));
    expect(steps.every(at => at >= 0)).toBe(true);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
  },
);

it('keeps the migration lists ordered with one number per migration', () => {
  const files = readdirSync('supabase/migrations').filter(name => /^\d{4}_.*\.sql$/.test(name)).sort();
  expect(new Set(files.map(name => name.slice(0, 4))).size).toBe(files.length);
  const listed = (file: string) => [...read(file).matchAll(/'(\d{4}_\w+\.sql)'/g)].map(match => match[1]);
  expect(listed('tools/plugin-db/bootstrap-test.mjs')).toEqual(files);
  expect(listed('tools/plugin-db/migrate.ts')).toEqual(files.slice(1));
  expect(files.slice(-5)).toEqual(['0033_report_notice.sql', '0037_match_archive.sql', '0038_friends.sql', '0039_lineup_saves.sql', '0040_player_ideas.sql']);
});
