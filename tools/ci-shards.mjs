import { globSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { checks } from './lib/registry.mjs';

const board = 'tools/plugin-board';
const fixtures = ['opening', 'board'];
export const testGlobs = [
  'src/**/*.test.ts', 'tools/**/*.test.ts', '.claude/hooks/**/*.test.ts',
  '{docs/2d-first-pieces,src/render/painted}/**/*.test.mjs',
];

// Files over one minute in the previous full test run; the deploy rows below have their own source. The app file gets a runner to itself.
// New files start with the default weight and enter a shard automatically.
const testSeconds = new Map([
  ['ios-size', 278], ['races', 259], ['motion', 238], ['lobby', 213], ['setup-owner', 110],
  ['profile', 86], ['real-host', 76], ['menus', 67], ['join-review', 62], ['motion-concepts', 61],
].map(([name, seconds]) => [`tools/plugin-${name}.test.ts`, seconds]));
// The deploy test files: a run of the seven files alone with 4 workers, 2026-11-25.
for (const [name, seconds] of [['sh', 62], ['slow-link', 56], ['sh-release', 49], ['publish', 36], ['live-check', 24], ['plugin-live-check', 10], ['keep-assets', 9]]) {
  testSeconds.set(`tools/deploy-${name}.test.ts`, seconds);
}
testSeconds.set('tools/painted-attack-package.test.ts', 88);
testSeconds.set('src/ai/search.test.ts', 84);
testSeconds.set('src/interface/people/screens/pages.test.ts', 79);

const needsPython = file => file.startsWith('tools/anim/') || [
  'animation-consolidation', 'animation-coverage', 'animation-replacement', 'animation-review-publication',
  'board-grain', 'lib/python-modules', 'release/release', 'results-store', 'stone-control',
].some(name => file === `tools/${name}.test.ts`);
const needsDatabase = file => file.endsWith('.db.test.ts') || file === 'tools/engines.test.ts';

function balance(items, initial, seconds, first = []) {
  const bins = initial.map(total => ({ items: [], total }));
  bins[0].items.push(...first);
  bins[0].total += first.reduce((sum, item) => sum + seconds(item), 0);
  for (const item of [...items].sort((a, b) => seconds(b) - seconds(a))) {
    const bin = bins.reduce((lightest, candidate) => candidate.total < lightest.total ? candidate : lightest);
    bin.items.push(item);
    bin.total += seconds(item);
  }
  return bins.map(bin => bin.items);
}

export const filePattern = files => files.length === 1 ? files[0] : `{${files.join(',')}}`;

export function checkShards({ registry = checks, selection = { mode: 'full', tests: [], checks: [] } } = {}) {
  const jobs = [];
  const files = selection.mode === 'docs' ? selection.tests ?? [] : globSync(testGlobs).sort();
  const all = selection.mode === 'full';
  const add = (name, browser, tests, entries = [], part = '') => {
    const picked = tests.filter(file => files.includes(file) && (all || selection.tests.some(pattern => matchesGlob(file, pattern))));
    if (picked.length || entries.length) {
      const browsers = [...new Set([...entries.flatMap(check => check.ciBrowsers ?? []), browser])];
      // The site fixture launches both engines itself, whichever ordinary shard owns it.
      if (picked.includes('src/render/lands/site.browser.test.ts') && !browsers.includes('webkit')) browsers.push('webkit');
      const testPages = entries.some(check => check.ciTestPages);
      const database = picked.some(needsDatabase) || entries.some(check => check.db);
      const python = picked.some(needsPython);
      jobs.push({ name, browser, browsers, database, python, tests: picked, checks: entries.map(check => check.name), part, testPages });
    }
  };
  if (selection.mode === 'docs') {
    add('verify', 'chromium', files);
    return jobs;
  }
  const selected = registry.filter(check => !check.gpu && (!check.byName || check.ci)
    && (all || selection.checks.includes(check.name)));
  const boardFiles = ['', '-input', '-drafts'].map(suffix => `${board}${suffix}.test.ts`);
  const app = 'tools/plugin-app.test.ts';
  // Share the short app job with the desktop scenes. Keep the same number of runners.
  const desktop = selected.filter(check => check.name === 'play-scenes' && check.ciParts?.includes('3'));
  add('test (app)', 'chromium', [app], desktop, desktop.length ? '3' : '');
  // The two game-screen sizes share the second test job, so the matrix needs no further runner.
  const games = selected.filter(check => check.name === 'play-scenes' && check.ciParts?.includes('4'));
  const ordinary = files.filter(file => file !== app && !boardFiles.includes(file));
  // Pay for the test database and Python installation only once across these two shards.
  const provisioned = ordinary.filter(file => needsPython(file) || needsDatabase(file));
  balance(ordinary.filter(file => !provisioned.includes(file)), [0, 0], file => testSeconds.get(file) ?? 3, provisioned)
    .forEach((group, i) => add(`test (${i + 1})`, 'chromium', group, i === 1 ? games : [], i === 1 && games.length ? '4' : ''));
  add('verify', 'chromium', [boardFiles[0], boardFiles[2]]);

  const webkit = selected.filter(check => check.webkit);
  add('browser-webkit', 'webkit', [boardFiles[0], 'tools/plugin-ios-size.test.ts', 'tools/plugin-preview-size.test.ts']);
  add('browser-webkit-board (input)', 'webkit', [boardFiles[1]], webkit);
  add('browser-webkit-board (drafts)', 'webkit', [boardFiles[2]], selected.filter(check => check.ci === 'release'));

  const journeys = selected.filter(check => !check.ci || check.ci === 'journey');
  const http = selected.filter(check => check.ci === 'plugin');
  const fixture = selected.filter(check => check.ci === 'fixture');
  // Allow for the HTTP, opening and board work already on these Chromium jobs.
  // Six December runs, median test and check time rounded to 10 seconds.
  const initial = all && http.length && fixture.length ? [0, 0, 0, 410, 470, 400] : [0, 0, 0];
  const groups = balance(journeys, initial, check => check.ciSeconds ?? check.limit)
    .map(group => selected.filter(check => group.includes(check)));
  groups.slice(0, 3).forEach((group, i) => add(`browser-default (${i + 1})`, 'chromium', [], group));
  add('browser-ui (http)', 'chromium', [], [...http, ...(groups[3] ?? [])], 'parallel');
  for (const browser of ['chromium', 'webkit']) {
    const name = browser === 'webkit' ? 'browser-webkit-ui' : 'browser-ui';
    fixtures.forEach((part, i) => add(`${name} (${part})`, browser,
      browser === 'chromium' && i === 0 ? [boardFiles[1]] : [],
      browser === 'chromium' ? [...fixture, ...(groups[4 + i] ?? [])] : fixture, part));
  }
  for (const check of selected.filter(check => check.ci === 'standalone')) {
    const browser = check.ciBrowsers?.[0] ?? check.channel ?? 'chromium';
    if (check.ciParts) check.ciParts.forEach(part => {
      if (part === '3' && desktop.includes(check) || part === '4' && games.includes(check)) return;
      add(`${check.name} (${part})`, browser, [], [check], part);
    });
    else add(check.name, browser, [], [check]);
  }
  return jobs;
}
