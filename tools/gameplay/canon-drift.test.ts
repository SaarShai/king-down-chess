import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GameRules } from '../../src/game-rules';
import { CANON } from '../../src/rules/game-config';
import { ALL_CARDS } from '../../src/rules/rules';
import { buildCanon, runCanon } from './canon-gen';
import { certify, runCertify } from './certify';
import { assessEvidence, EVIDENCE_SCHEMA, parseEvidence } from './evidence';
import * as source from './source';

let dir: string, canonFile: string, canon: ReturnType<typeof buildCanon>;
const harnessId = 'a'.repeat(64);

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'gameplay-canon-'));
  canonFile = join(dir, 'canon.json');
  canon = buildCanon();
  writeFileSync(canonFile, canon.text);
});
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

function syntheticEvidence() {
  const { sourceId, commit } = canon.spec.source;
  const source = { sourceId, commit };
  const mode = { focusedVsFriendly: [0.51, 0.62], fierceVsFocused: [0.55, 0.68] };
  return {
    schema: EVIDENCE_SCHEMA,
    kernel: { source, cases: 2, failed: 0, covered: 1, required: 1 },
    empirical: [{ source, kind: 'synergy', samples: 2 }],
    playtester: { source, harnessId, results: { C1: 'PASS', C4: 'PASS', C8: 'PASS', C9: 'PASS' } },
    ladder: { source, cardPlays: 2, chooserBurns: 0, issues: 0, evaluators: ['browser'],
      modes: Object.fromEntries(CANON.modes.map(id => [id, mode])) },
  };
}

describe('gameplay canon', () => {
  it('generates stable facts from the engine, with stated matrix layers and executable checks kept separate', () => {
    expect(canon.spec.source.sourceId).toMatch(source.SOURCE_ID);
    expect(canon.spec.catalog.cards.map(card => card.id)).toEqual(ALL_CARDS);
    expect(canon.spec.setup.defaultDeal).toEqual(CANON.fairBand);
    expect(canon.spec.matrix.evidence).toBe('stated');
    expect(canon.spec.checks).toContainEqual({ id: 'engine/freeze-lasts-through-reply', pass: true });
    expect(canon.failed).toEqual([]);
    expect(buildCanon().text).toBe(canon.text);
  });

  it('generates a file and detects drift and absence without rewriting', () => {
    const target = join(dir, 'checked.json');
    expect(runCanon(['--check', target])).toMatchObject({ code: 1, status: 'MISSING' });
    expect(runCanon(['--out', target])).toMatchObject({ code: 0, status: 'GENERATED' });
    expect(runCanon(['--check', target])).toMatchObject({ code: 0, status: 'CURRENT' });
    const drifted = canon.text.replace('gameplay-canon/1', 'gameplay-canon/0');
    writeFileSync(target, drifted);
    expect(runCanon(['--check', target])).toMatchObject({ code: 1, reason: 'canon_differs' });
    expect(readFileSync(target, 'utf8')).toBe(drifted);
  });

  it('catches a changed mechanic even when the stored canon still matches ordinary source', () => {
    const original = GameRules.prototype.legalMoves;
    const override = vi.spyOn(GameRules.prototype, 'legalMoves')
      .mockImplementation(function (this: GameRules, position) { return original.call(this, position).filter(move => !move.shove); });
    try {
      for (const option of ['--check', '--out']) {
        expect(runCanon([option, canonFile])).toMatchObject({ code: 1, reason: 'fact_checks_failed',
          failed: ['engine/shove', 'engine/shove.mirror'] });
      }
      expect(readFileSync(canonFile, 'utf8')).toBe(canon.text);
    } finally { override.mockRestore(); }
  });
});

describe('gameplay certification', () => {
  beforeAll(() => {
    const stamp = vi.spyOn(source, 'sourceStamp').mockReturnValue({ ...canon.spec.source, dirty: false });
    writeFileSync(canonFile, buildCanon().text);
    return () => { stamp.mockRestore(); };
  });

  it('reports missing inputs as incomplete, even with a current canon', () => {
    expect(runCertify(['--canon', canonFile])).toMatchObject({
      code: 3, verdict: 'INCOMPLETE', evidenceInput: 'not_supplied', checks: {
        canon: { status: 'pass' }, kernel: { status: 'missing', reason: 'evidence_missing' },
        empirical: { status: 'missing' }, playtester: { status: 'missing' }, ladder: { status: 'missing' },
      },
    });
    expect(runCertify(['--canon', canonFile, '--evidence', join(dir, 'not-there.json')]))
      .toMatchObject({ code: 3, evidenceInput: 'file_missing' });
  });

  it('reports all gates passing for complete, current synthetic evidence without repeating extra input fields', () => {
    const evidence = { ...syntheticEvidence(), privateMetadata: 'do-not-repeat' };
    const report = certify(canonFile, JSON.stringify(evidence), harnessId);
    expect(report).toMatchObject({ code: 0, verdict: 'PASS', evidenceSha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(JSON.stringify(report)).not.toContain(evidence.privateMetadata);
  });

  it.each([
    ['stale', { sourceId: `kd-gameplay-v1:${'0'.repeat(64)}` }, 2, 'source_id_differs'],
    ['unknown', undefined, undefined, 'source_identity_missing'],
    ['unknown', { sourceId: 'legacy' }, -1, 'oracle_metadata_invalid'],
  ] as const)('does not let %s oracle metadata block otherwise complete certification', (status, source, samples, reason) => {
    const fixture = syntheticEvidence();
    const evidence = { ...fixture, empirical: [...fixture.empirical, { kind: 'oracle', source, samples }] };
    expect(certify(canonFile, JSON.stringify(evidence), harnessId)).toMatchObject({
      code: 0, verdict: 'PASS',
      checks: { empirical: { status: 'pass' } },
      measurements: [{ kind: 'synergy', status: 'pass' }, { kind: 'oracle', status, reason }],
    });
  });

  it('distinguishes stale digests, absent identity, and legacy fingerprints; an oracle cannot pass the gate', () => {
    const fixture = syntheticEvidence();
    const { source } = fixture.kernel;
    const evidence = { ...fixture, empirical: [
      { source, kind: 'oracle', samples: 2 },
      { source: { ...source, sourceId: `kd-gameplay-v1:${'0'.repeat(64)}` }, kind: 'balance', samples: 2 },
      { source: { commit: source.commit }, kind: 'synergy', samples: 2 },
      { source: { sourceId: `kd-source-v1:${'0'.repeat(64)}` }, kind: 'playtest', samples: 2 },
      { kind: 'balance', samples: 2 },
    ] };
    expect(certify(canonFile, JSON.stringify(evidence), harnessId)).toMatchObject({
      code: 3, checks: { empirical: { status: 'unknown', reason: 'no_current_measurement' } },
      measurements: [
        { kind: 'oracle', status: 'pass', freshness: 'current' },
        { kind: 'balance', status: 'stale', reason: 'source_id_differs' },
        { kind: 'synergy', status: 'unknown', reason: 'commit_without_source_id' },
        { kind: 'playtest', status: 'unknown', reason: 'source_id_version_unsupported' },
        { kind: 'balance', status: 'unknown', reason: 'source_identity_missing' },
      ],
    });
  });

  it('accepts the same source content across commits, but not a dirty scope', () => {
    const fixture = syntheticEvidence();
    fixture.kernel.source.commit = '0'.repeat(40);
    const evidence = parseEvidence(JSON.stringify(fixture));
    expect(assessEvidence(evidence, { ...canon.spec.source, dirty: false }).kernel.status).toBe('pass');
    expect(assessEvidence(evidence, { ...canon.spec.source, dirty: true }).kernel)
      .toEqual({ status: 'unknown', reason: 'source_worktree_dirty' });
  });

  it('requires a current harness, all required canaries, and a strict ladder in every mode', () => {
    const evidence = syntheticEvidence();
    expect(certify(canonFile, JSON.stringify(evidence))).toMatchObject({ code: 3, checks: {
      playtester: { status: 'unknown', reason: 'harness_identity_missing' },
    } });
    const { C9: _omitted, ...results } = evidence.playtester.results;
    const partial = { ...evidence, playtester: { ...evidence.playtester, results } };
    expect(certify(canonFile, JSON.stringify(partial), 'b'.repeat(64))).toMatchObject({ code: 3, checks: {
      playtester: { status: 'stale', reason: 'harness_id_differs' },
    } });
    expect(certify(canonFile, JSON.stringify(partial), harnessId)).toMatchObject({ code: 3, checks: {
      playtester: { status: 'missing', reason: 'required_canary_missing' },
    } });
    evidence.ladder.modes.cards = { focusedVsFriendly: [0.5, 0.6], fierceVsFocused: [0.55, 0.65] };
    expect(certify(canonFile, JSON.stringify(evidence), harnessId)).toMatchObject({ code: 1, verdict: 'FAIL',
      checks: { ladder: { status: 'fail', reason: 'adjacent_skill_intervals_overlap_half' } } });
  });

  it('rejects malformed evidence without leaking its values or treating it as absent', () => {
    expect(certify(canonFile, '{"not-json"')).toMatchObject({ code: 2, reason: 'evidence_not_json' });
    const evidence = syntheticEvidence();
    evidence.empirical[0].samples = -1;
    expect(certify(canonFile, JSON.stringify(evidence))).toMatchObject({ code: 2, reason: 'evidence_schema_invalid' });
  });
});
