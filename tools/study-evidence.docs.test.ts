import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openStudyReceipts, receiptBytes, sha256 } from './lib/study-receipts.mjs';
import { evidenceSchema, exportEvidence } from './study-evidence.mjs';

const dir = 'docs/balance/evidence';
const decisionPath = 'docs/gameplay/DECISIONS.md';
const decision = 'KD-2026-12-12-FIXTURE';

function evidenceLinks(text: string, files: Map<string, string>) {
  const linked = new Set<string>();
  for (const section of text.split(/^## /m)) {
    const owner = section.split(/\r?\n/, 1)[0].trim();
    for (const link of section.matchAll(/\]\(([^)\n]*balance\/evidence\/[^)\n]*)\)/g)) {
      const file = link[1].slice('../balance/evidence/'.length);
      if (link[1] !== `../balance/evidence/${file}` || files.get(file) !== owner) {
        throw new Error(`Missing or mismatched evidence: ${link[1]}`);
      }
      linked.add(file);
    }
  }
  for (const file of files.keys()) if (!linked.has(file)) throw new Error(`Unlinked evidence: ${file}`);
}

it('checks both directions of each decision link without reading the private store', () => {
  const files = new Map<string, string>();
  const text = existsSync(decisionPath) ? readFileSync(decisionPath, 'utf8') : '';
  for (const file of existsSync(dir) ? readdirSync(dir) : []) {
    const bytes = readFileSync(join(dir, file));
    expect(bytes.length).toBeLessThan(4096);
    const row = evidenceSchema.parse(JSON.parse(bytes.toString()));
    expect(file).toBe(`${row.study}.json`);
    files.set(file, row.decision);
  }
  evidenceLinks(text, files);
});

it('rejects dangling links, orphaned files and a second decision borrowing another study', () => {
  const files = new Map([['proof.json', decision]]);
  const text = `## ${decision}\n[Evidence](../balance/evidence/proof.json)`;
  evidenceLinks(text, files);
  expect(() => evidenceLinks('', files)).toThrow('Unlinked');
  expect(() => evidenceLinks(text, new Map())).toThrow('Missing');
  expect(() => evidenceLinks(text.replace('../balance/', 'balance/'), files)).toThrow('mismatched');
  expect(() => evidenceLinks(`${text}\n${text.replace('FIXTURE', 'OTHER')}`, files)).toThrow('mismatched');
});

it('exports only the registered statistic from complete, distinct pairs with known attempts', async () => {
  const root = mkdtempSync(join(tmpdir(), 'evidence-'));
  try {
    const store = openStudyReceipts(root);
    const id = 'private-label';
    const source = { commit: 'a'.repeat(40), contentSha256: 'b'.repeat(64) };
    const schedule = ['white', 'black'].map(color => ({
      jobId: color, pairId: 'pair', color, seed: 0, startSha256: 'c'.repeat(64),
    }));
    const study = store.registerStudy({
      id, source, kind: 'comparison', question: 'Fixture?', rules: { fixture: true }, setup: { fixture: true },
      bot: { fixture: true }, budget: { fixture: true }, seeds: [0], metric: 'White score', stoppingRule: 'fixture', schedule,
    });
    const attempt = await store.dispatchAttempt(id, { host: id, provider: id, jobIds: ['white', 'black'] },
      () => ({ status: 'accepted', providerJobId: id }));
    expect(() => exportEvidence(id, decision, root)).toThrow('Resolve unknown');
    const rows = schedule.map((job, i) => ({ ...job, status: 'finished', result: i ? 0.5 : 1, endReason: i ? 'stalemate' : 'checkmate' }));
    const publish = () => {
      const bytes = receiptBytes({ version: 1, source, studyId: id, studySha256: study.sha256, attemptId: attempt.record.id,
        attemptSha256: attempt.sha256, providerJobId: id, status: 'complete', rows });
      store.stageReturn(id, attempt.record.id, { bytes, sha256: sha256(bytes) });
    };
    publish();
    publish();
    const proof = exportEvidence(id, decision, root);
    expect(proof).toMatchObject({ decision, pairs: 1, games: 2, estimate: 0.75, interval: [0, 1] });
    expect(JSON.stringify(proof)).not.toContain(id);
    for (const extra of [{ games: 8 }, { interval: [0.75, 0.75] }, { host: id }, { seeds: [] }, { files: [] }]) {
      expect(evidenceSchema.safeParse({ ...proof, ...extra }).success).toBe(false);
    }
    const retry = await store.dispatchAttempt(id, { host: id, provider: id, jobIds: ['white', 'black'] },
      () => ({ status: 'accepted', providerJobId: 'retry' }));
    for (const status of ['partial', 'complete']) {
      const bytes = receiptBytes({ version: 1, source, studyId: id, studySha256: study.sha256, attemptId: retry.record.id,
        attemptSha256: retry.sha256, providerJobId: 'retry', status, rows: status === 'partial' ? rows.slice(0, 1) : rows });
      store.stageReturn(id, retry.record.id, { bytes, sha256: sha256(bytes) });
      if (status === 'partial') expect(() => exportEvidence(id, decision, root)).toThrow('partial');
    }
    expect(exportEvidence(id, decision, root)).toMatchObject({ pairs: 1, games: 2, estimate: 0.75 });
    rows[0].result = 0;
    publish();
    expect(() => exportEvidence(id, decision, root)).toThrow('conflicts');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('exports an artifact digest for a completed fit, never a strength estimate or training inputs', async () => {
  const root = mkdtempSync(join(tmpdir(), 'fit-evidence-'));
  try {
    const store = openStudyReceipts(root);
    const id = 'private-fit';
    const source = { commit: 'a'.repeat(40), contentSha256: 'b'.repeat(64) };
    const job = { jobId: 'fit', seed: 0, artifactId: 'candidate' };
    const study = store.registerStudy({
      id, kind: 'training', source, question: 'Fixture?', rules: { fixture: true }, setup: { fixture: true },
      bot: { fixture: true }, budget: { fixture: true }, seeds: [0], metric: 'loss', stoppingRule: 'fixture', schedule: [job],
    });
    const attempt = await store.dispatchAttempt(id, { host: id, provider: id, jobIds: ['fit'] },
      () => ({ status: 'accepted', providerJobId: id }));
    const artifact = Buffer.from('fixture weights');
    const artifactSha256 = sha256(artifact);
    for (const status of ['partial', 'complete']) {
      const bytes = receiptBytes({ version: 1, studyId: id, source, studySha256: study.sha256, attemptId: attempt.record.id,
        attemptSha256: attempt.sha256, providerJobId: id, status, rows: [{ ...job, status: 'finished', artifactSha256 }] });
      store.stageReturn(id, attempt.record.id, { bytes, sha256: sha256(bytes), artifacts: new Map([[artifactSha256, artifact]]) });
      if (status === 'partial') expect(() => exportEvidence(id, decision, root)).toThrow('partial');
    }
    const proof = exportEvidence(id, decision, root);
    expect(proof).toMatchObject({ decision, kind: 'training', artifact: artifactSha256 });
    expect(proof).not.toHaveProperty('estimate');
    expect(JSON.stringify(proof)).not.toContain(id);
    expect(evidenceSchema.safeParse({ ...proof, candidatePath: id }).success).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
