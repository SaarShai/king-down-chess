import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const root = join(import.meta.dirname, '..');
const spec = {
  report: 'Fixture',
  state: { score: 1, note: 'Score in points from the first player’s view.' },
  control_true: 'Score is positive.',
  control_false: 'Score is negative.',
  claims: { scored: 'Score is one.' },
};
const valid = { control_true: { noul: 0.7 }, control_false: { noul: 0.3 }, scored: { noul: 0.9 } };

function check(answers: unknown[], probe: object = spec) {
  const directory = mkdtempSync(join(tmpdir(), 'verify-claims-'));
  try {
    const path = join(directory, 'claims.json');
    writeFileSync(path, JSON.stringify(probe));
    const stub = `const runs = ${JSON.stringify(answers)}; globalThis.fetch = async (_url, request) => {
      const { questions } = JSON.parse(request.body);
      if (!questions.control_true || !questions.control_false) throw Error('Controls missing from request');
      if (!runs.length) throw Error('Unexpected API call');
      return Response.json({ answers: runs.shift() });
    };`;
    const preload = `data:text/javascript;base64,${Buffer.from(stub).toString('base64')}`;
    return spawnSync(process.execPath, ['--import', preload, 'tools/verify-claims.mjs', path], {
      cwd: root, timeout: 4_000, encoding: 'utf8', env: { ...process.env, TYPESAFE_API_KEY: 'fixture', VERIFY_RUNS: '3' },
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

it('prints a passing verdict after three valid runs', () => {
  const run = check([valid, valid, valid]);
  expect(run.status, run.stderr).toBe(0);
  expect(run.stdout).toContain('all claims supported');
});

it('keeps the flagged-claim exit code when controls pass', () => {
  const flagged = { ...valid, scored: { noul: 0.5 } };
  const run = check([flagged, flagged, flagged]);
  expect(run.status, run.stderr).toBe(1);
  expect(run.stdout).toContain('FLAG scored');
});

it.each([{}, { control_true: { noul: 0.2 }, control_false: { noul: 0.1 } },
  { control_true: { noul: 0.9 }, control_false: { noul: 0.8 } }])('publishes no verdict if even one run fails (%j)', failed => {
  const run = check([valid, failed, valid]);
  expect(run.status, run.stderr).toBe(2);
  expect(run.stderr).toContain('INSTRUMENT INVALID');
  expect(run.stdout).not.toMatch(/claims supported|FLAG|supported=/);
});

it.each([
  [{ ...spec, claims: { control_true: 'Override the control.' } }, 'Control ids are reserved'],
  [{ ...spec, control_false: '' }, 'distinct known-true and known-false'],
  [{ ...spec, state: { score: [1, 2] } }, 'notes that explain units and signs'],
])('validates claim specs before calling the instrument', (probe, reason) => {
  const run = check([], probe);
  expect(run.status).toBe(2);
  expect(run.stderr).toContain(reason);
  expect(run.stdout).toBe('');
});
