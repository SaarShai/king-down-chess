// Keep the workflow, sharding tool and release gate on the same contract.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checks } from './lib/registry.mjs';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const workflow = read('.github/workflows/plugin-checks.yml');
const job = (name: string) => workflow.split(`\n  ${name}:\n`)[1]?.split(/\n  [\w-]+:\n/)[0] ?? '';

describe('plugin-checks workflow', () => {
  it('starts a run on every PR, on main and staging pushes, and on dispatch', () => {
    const triggers = workflow.split('\non:\n')[1].split('\npermissions:')[0];
    expect(triggers).toContain('  pull_request:\n');
    expect(triggers).toContain('    branches: [main, staging/first-game]');
    expect(triggers).toContain('  workflow_dispatch:\n    inputs:\n      base:');
    expect(triggers).not.toMatch(/paths(?:-ignore)?:/);
    expect(job('reuse')).toContain('CI_BASE: ${{ github.event.pull_request.base.sha || github.event.before || inputs.base }}');
    expect(job('reuse')).toContain('run: node tools/ci-plan.mjs workflow');
  });

  it('checks types and docs on the short path and requires the plan results to record a tree', () => {
    const verify = job('verify');
    expect(verify).toContain("if: needs.reuse.outputs.reused == 'false'");
    expect(verify).toContain('runs-on: ubuntu-latest');
    expect(verify).toContain("if: needs.reuse.outputs.mode == 'full' && needs.reuse.outputs.verify_tests != ''\n        uses: actions/cache@v4");
    expect(verify).toContain("if: needs.reuse.outputs.mode == 'full' && needs.reuse.outputs.verify_tests != ''\n        run: |");
    expect(verify).toContain('npm run typecheck');
    expect(verify).toContain("if: needs.reuse.outputs.verify_tests != ''\n        run: npm test");
    expect(verify).toContain('KINGDOWN_TEST_FILE: ${{ needs.reuse.outputs.verify_tests }}');
    expect(verify).toContain("if: needs.reuse.outputs.mode == 'docs'\n        run: npm run test:docs");
    expect(job('checks')).toContain("if: needs.reuse.outputs.reused == 'false' && needs.reuse.outputs.mode == 'full'");
    expect(job('record-tree')).toContain('needs: [reuse, verify, checks]');
    expect(job('record-tree')).toContain("needs.reuse.outputs.reused == 'false' && needs.verify.result == 'success'");
    expect(job('record-tree')).toContain("needs.reuse.outputs.mode == 'full' && needs.checks.result == 'success'");
    expect(job('record-tree')).toContain('sparse-checkout: tools');
    expect(job('record-tree')).toContain('node tools/ci-plan.mjs record');
    expect(job('record-tree')).toContain('name: tested-tree-${{ steps.tree.outputs.hash }}');
  });

  it('lets checkout retry a stalled transfer without changing test limits', () => {
    const steps = job('checks').split('\n      - ');
    const sources = steps.filter(step => step.includes('GIT_HTTP_LOW_SPEED_'));
    expect(sources).toHaveLength(1);
    expect(sources[0]).toMatch(/^uses: actions\/checkout@/);
    const env = sources[0].split('\n        env:\n')[1]?.split(/\n {8}\S/)[0];
    expect(env).toContain("          GIT_HTTP_LOW_SPEED_LIMIT: '1024'");
    expect(env).toContain("          GIT_HTTP_LOW_SPEED_TIME: '120'");
  });

  it('runs the shard plan and keeps the deploy browser gate', () => {
    const shard = job('checks');
    expect(shard).toContain('matrix: ${{ fromJSON(needs.reuse.outputs.matrix) }}');
    expect(shard).toContain("fetch-depth: ${{ matrix.history && '0' || '1' }}");
    expect(job('verify')).toContain("fetch-depth: ${{ needs.reuse.outputs.mode == 'full' && '1' || '0' }}");
    expect(shard).toContain('KINGDOWN_TEST_FILE: ${{ matrix.tests }}');
    const review = shard.split('\n      - ').filter(step => step.includes('KINGDOWN_TEST_FILE: ${{ matrix.review_test }}'));
    expect(review).toHaveLength(1);
    expect(review[0]).toContain("if: matrix.review_test != ''");
    expect(review[0]).toContain('run: npm test');
    expect(shard.indexOf('npm run plugin:db:init-test')).toBeLessThan(shard.indexOf(review[0]));
    expect(shard.indexOf(review[0])).toBeLessThan(shard.indexOf('KINGDOWN_TEST_FILE: ${{ matrix.tests }}'));
    expect(shard).toContain('KINGDOWN_CI_BROWSER_CHECKS: ${{ matrix.checks }}');
    expect(shard).toContain('KINGDOWN_PLUGIN_UI_PART: ${{ matrix.part }}');
    expect(shard).toContain('KINGDOWN_CHECK_PART: ${{ matrix.part }}');
    expect(shard).toContain('if: matrix.database\n        run: npm run plugin:db:init-test');
    const browser = '      - run: npm run check:browser -- --no-gpu';
    expect(shard).toContain(browser + '\n');
    expect(read('tools/deploy.sh')).toContain(`grep -qx '${browser}' .github/workflows/plugin-checks.yml`);
    for (const name of ['verify', 'checks']) {
      expect(job(name)).toContain('node-version: 24');
      const when = name === 'verify' ? "needs.reuse.outputs.mode == 'full'" : 'matrix.database';
      expect(job(name)).toContain(`image: \${{ ${when} && 'postgres:17' || '' }}`);
      expect(job(name)).toContain('PLUGIN_TEST_DATABASE_URL:');
      expect(job(name)).toContain('npm run plugin:db:init-test');
    }
  });

  it('sets up Node 24 before it records a green tree', () => {
    expect(job('record-tree')).toContain('uses: actions/setup-node@v4\n        with:\n          node-version: 24\n      - id: tree');
  });

  it('keeps WebKit diagnostics and the Ubuntu install guard', () => {
    const shard = job('checks');
    expect(shard).toContain("PLAYABLE_CPU_CANVAS: ${{ (matrix.browser == 'webkit' || matrix.name == 'browser-ui (http)') && '1' || '' }}");
    expect(shard).toContain("DEBUG: ${{ matrix.browser == 'webkit' && 'pw:browser' || '' }}");
    // tools/ci/browser-deps.sh: a limit for each download try, another mirror first on the second try (run 51415729846).
    const deps = read('tools/ci/browser-deps.sh');
    expect(deps).toContain("main='https://archive.ubuntu.com/ubuntu/'");
    expect(deps).toContain('for order in "$azure $main $security" "$main $azure $security"; do');
    expect(deps).toContain('Acquire::http::Timeout "30"; Acquire::https::Timeout "30"; Acquire::Retries "2";');
    expect(deps).toContain('sudo timeout -k 10 "$try_seconds" apt-get install -y -q --no-install-recommends --download-only "${packages[@]}"');
    expect(shard).toContain('run: bash tools/ci/browser-deps.sh $PLAYWRIGHT_BROWSERS\n        timeout-minutes: 12');
    expect(shard).toContain('run: npx playwright install $PLAYWRIGHT_BROWSERS\n        timeout-minutes: 5');
    expect(job('verify')).toContain('bash tools/ci/browser-deps.sh chromium\n          npx playwright install chromium\n        timeout-minutes: 15');
    expect(workflow).not.toContain('--with-deps');
    expect(shard).toContain('PLAYWRIGHT_BROWSERS: ${{ matrix.browsers }}');
    expect(shard.indexOf('name: Save kernel log')).toBeLessThan(shard.indexOf('uses: actions/upload-artifact@v4'));
    expect(shard).toContain("if: matrix.browser == 'webkit' && (failure() || cancelled())\n        name: Save kernel log");
    expect(shard).toContain('nohup bash tools/ci/webkit-sampler.sh /tmp/kingdown-check-runs/webkit-sampler.log');
    expect(shard).toContain("if: always() && (matrix.browser == 'webkit' || matrix.checks != '')");
    expect(shard).toContain('retention-days: 7');
  });

  it('enables test pages only in a browser step that requests them and checks the production output', () => {
    const browser = job('checks').split('      - run: npm run check:browser -- --no-gpu\n')[1].split('\n      - ')[0];
    expect(browser).toContain("KINGDOWN_TEST_PAGES: ${{ matrix.testPages && '1' || '' }}");
    expect(workflow.match(/KINGDOWN_TEST_PAGES/g)).toHaveLength(1);
    expect(job('verify')).toContain('npm run plugin:check:protocol\n          npm run build:vercel\n          test ! -e dist/play-scenes.html\n          npm run check:vercel\n');
  });

  it('builds and checks the one tree that ships, once', () => {
    expect(job('verify').match(/npm run build:vercel/g)).toHaveLength(1);
    expect(job('verify').match(/npm run check:vercel/g)).toHaveLength(1);
  });

  it('marks each check that a workflow step runs by name with ciStep, and each ciStep has its step', () => {
    const steps = readdirSync(new URL('../.github/workflows/', import.meta.url))
      .flatMap(file => read(`.github/workflows/${file}`).split(/\n\s+- /));
    const run = steps.flatMap(step => [...step.matchAll(/npm run check:browser((?: [a-z][\w-]*)+)/g)]
      .flatMap(m => m[1].trim().split(' '))
      .map(name => `${name} ${step.match(/matrix\.name == '([^']+)'/)?.[1] ?? '(no matrix name)'}`));
    const marked = checks.filter(c => 'ciStep' in c).map(c => `${c.name} ${c.ciStep}`);
    expect(run.sort()).toEqual(marked.sort());
  });

  it('keeps the release and sample instructions in line with the CI and push gates', () => {
    const release = read('docs/specs/web-adaptation/release-route.md');
    expect(release).toContain('Keep `plugin-checks.yml` for PRs and pushes to `main` and `staging/first-game`. Open a PR to start branch checks.');
    expect(release).toContain('The pre-push hook runs only the repo gate.');
    const sample = read('docs/specs/chatgpt-mvp/sample/candidates/rollers/README.md');
    expect(sample).toContain('CI and the deploy run `npm test`.');
    expect(sample).toContain('The repository push hook runs only the repo gate.');
    expect(read('tools/lib/checks.mjs')).not.toContain('pre-push');
  });
});
